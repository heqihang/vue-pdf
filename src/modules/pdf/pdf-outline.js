export const createPdfOutline = ({ document, toggle, panel, viewer }) => {
  const content = panel.querySelector('.pdf-outline-content');
  let doc, linkService, request = 0, navigation = 0, loaded = false, current;
  let outlinePromise, pageIndex = [], pageNumber = 1, pageTop = null, clicked = null;
  let destinations = new WeakMap();
  const labels = new Map(), translations = new Map();
  const read = () => {
    if (!doc) return Promise.resolve([]);
    if (!outlinePromise) {
      const active = doc;
      outlinePromise = active.getOutline().then(items => items || []).catch(error => {
        if (active === doc) outlinePromise = null;
        throw error;
      });
    }
    return outlinePromise;
  };
  const entryId = (parent, index) => `${parent}-${index + 1}`;
  const originalTitle = item => item.title?.trim() || '未命名书签';
  const outlineSegments = async () => {
    const items = await read(), rows = [];
    const visit = (nodes, parent) => nodes.forEach((item, index) => {
      const id = entryId(parent, index);
      rows.push({id, text: translations.get(id) ?? originalTitle(item), element: 'bookmark'});
      visit(item.items || [], id);
    });
    visit(items, 'outline');
    return rows;
  };
  const setOpen = open => {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    viewer.classList.toggle('pdf-outline-open', open);
  };
  const message = text => {
    const row = document.createElement('p');
    row.textContent = text;
    row.setAttribute('role', 'status');
    content.replaceChildren(row);
  };
  const resolveDestination = (item, active) => {
    if (!destinations.has(item)) destinations.set(item, (async () => {
      const dest = typeof item.dest === 'string' ? await active.getDestination(item.dest) : item.dest;
      if (!Array.isArray(dest)) throw new Error('无效书签');
      const [ref, ...position] = dest;
      const index = Number.isInteger(ref) ? ref : await active.getPageIndex(ref);
      if (!Number.isInteger(index) || index < 0 || index >= active.numPages) throw new Error('无效页码');
      return [index, ...position];
    })());
    return destinations.get(item);
  };
  const highlight = id => {
    if (panel.hidden) return;
    if (id) {
      const parts = id.split('-');
      for (let i = 2; i < parts.length; i++) labels.get(parts.slice(0, i).join('-'))?.expandBranch?.(true);
    }
    const label = labels.get(id)?.label;
    if (current !== label) {
      current?.removeAttribute('aria-current');
      label?.setAttribute('aria-current', 'location');
      current = label;
    }
    if (!label) return;
    const row = label.getBoundingClientRect(), viewport = content.getBoundingClientRect();
    if (row.top < viewport.top) content.scrollTop += row.top - viewport.top;
    else if (row.bottom > viewport.bottom) content.scrollTop += Math.min(row.bottom - viewport.bottom, row.top - viewport.top);
  };
  const syncChapter = () => {
    if (panel.hidden) return;
    if (clicked?.page === pageNumber) { highlight(clicked.id); return; }
    let low = 0, high = pageIndex.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      const entry = pageIndex[mid];
      if (entry.page < pageNumber || (entry.page === pageNumber &&
        (pageTop === null || entry.top >= pageTop - 16))) low = mid + 1;
      else high = mid;
    }
    let entry = pageIndex[low - 1];
    if (pageTop === null && entry?.page === pageNumber) {
      let first = low - 1;
      while (first && pageIndex[first - 1].page === pageNumber) first--;
      const top = pageIndex[first].top;
      while (first + 1 < low && pageIndex[first + 1].top === top) first++;
      entry = pageIndex[first];
    }
    highlight(entry?.id);
  };
  const indexChapters = async (items, active, seq) => {
    const entries = [];
    const visit = (nodes, parent, depth) => nodes.forEach((item, i) => {
      const id = entryId(parent, i);
      if (item.dest != null) entries.push({item, id, depth, order: entries.length});
      visit(item.items || [], id, depth + 1);
    });
    visit(items, 'outline', 1);
    const indexed = [];
    for (let i = 0; i < entries.length; i += 32) {
      const batch = await Promise.all(entries.slice(i, i + 32).map(async entry => {
        try {
          const [index, mode, x, y, , rectTop] = await resolveDestination(entry.item, active);
          const coordinate = mode?.name === 'XYZ' ? y : mode?.name === 'FitR' ? rectTop
            : ['FitH', 'FitBH'].includes(mode?.name) ? x : null;
          return {...entry, page: index + 1, top: Number.isFinite(coordinate) ? coordinate : Infinity};
        } catch { return null; }
      }));
      if (seq !== request || active !== doc) return;
      indexed.push(...batch.filter(Boolean));
    }
    // PDF 坐标从下向上增长：同页按从上到下的阅读顺序排列。
    // 完全同一位置仍优先更具体的下级章节。
    pageIndex = indexed.sort((a,b) => a.page-b.page || (a.top === b.top ? 0 : b.top-a.top) || a.depth-b.depth || b.order-a.order);
    syncChapter();
  };
  const list = (items, parent = 'outline') => {
    const group = document.createElement('ul');
    for (const [index, item] of items.entries()) {
      const id = entryId(parent, index);
      const li = document.createElement('li');
      const row = document.createElement('div');
      row.className = 'pdf-outline-row';
      const title = translations.get(id) ?? originalTitle(item);
      let branch, expandBranch;
      const children = item.items || [];
      if (children.length) {
        branch = document.createElement('button');
        branch.type = 'button';
        branch.className = 'pdf-outline-branch';
        branch.textContent = '›';
        branch.setAttribute('aria-label', `展开或折叠：${title}`);
        branch.setAttribute('aria-expanded', 'false');
        expandBranch = expand => {
          if (!row.nextElementSibling) li.append(list(children, id));
          branch.setAttribute('aria-expanded', String(expand));
          row.nextElementSibling.hidden = !expand;
        };
        branch.addEventListener('click', () => expandBranch(branch.getAttribute('aria-expanded') === 'false'));
        row.append(branch);
      }
      const label = document.createElement(item.dest != null ? 'button' : 'span');
      label.className = 'pdf-outline-label';
      label.textContent = title;
      labels.set(id, { label, branch, expandBranch, originalText:originalTitle(item) });
      if (item.dest != null) {
        label.type = 'button';
        label.addEventListener('click', async () => {
          const service = linkService;
          const active = doc;
          const sequence = ++navigation;
          try {
            const destination = await resolveDestination(item, active);
            if (sequence !== navigation || active !== doc) return;
            const targetPage = destination[0] + 1;
            clicked = {id, page: targetPage};
            await service.goToDestination(destination);
            if (sequence !== navigation || active !== doc || clicked?.id !== id) return;
            highlight(id);
          } catch {
            if (sequence === navigation && active === doc) { clicked = null; syncChapter(); error.textContent = '无法跳转到此书签。'; }
            return;
          }
          error.textContent = '';
        });
      }
      row.append(label);
      li.append(row);
      group.append(li);
    }
    return group;
  };
  const error = panel.querySelector('.pdf-outline-error');
  const toggleTitle = toggle.getAttribute('title');
  const showOutline = async (automatic = false) => {
    if (!doc) return;
    if (loaded) { setOpen(true); syncChapter(); return; }
    const seq = ++request;
    toggle.disabled = true;
    try {
      const items = await read();
      if (seq !== request) return;
      if (!items.length) {
        toggle.title = '此 PDF 没有内置书签';
        return;
      }
      content.replaceChildren(list(items));
      loaded = true;
      toggle.hidden = false;
      toggle.disabled = false;
      setOpen(true);
      void indexChapters(items, doc, seq);
    } catch {
      if (seq !== request) return;
      toggle.disabled = false;
      if (!automatic) {
        message('无法读取文档大纲。关闭后可重试。');
        setOpen(true);
      }
    }
  };
  toggle.addEventListener('click', () => {
    if (!doc) return;
    if (panel.hidden) void showOutline();
    else setOpen(false);
  });
  return {
    segments: outlineSegments,
    snapshotTranslations: () => [...translations],
    async prepareTranslations(segments) {
      const active=doc,entries = new Map((await outlineSegments()).map(row => [row.id, row.text]));
      if(active!==doc)throw new Error('PDF 已切换');
      const changes=new Map();
      for(const row of segments){
        if(!entries.has(row.id))throw new Error('JSON 的大纲 ID 与当前 PDF 不匹配，未修改正文和大纲。');
        if(typeof row.text!=='string'||!row.text.trim())throw new Error('JSON 的大纲标题不能为空，未修改正文和大纲。');
        if(row.text!==entries.get(row.id))changes.set(row.id,row.text);
      }
      return changes;
    },
    applyTranslations(changes) {
      for (const [id, text] of changes) {
        translations.set(id, text);
        const rendered = labels.get(id);
        if (!rendered) continue;
        rendered.label.textContent = text;
        rendered.branch?.setAttribute('aria-label', `展开或折叠：${text}`);
      }
      return changes.size;
    },
    restoreTranslations(saved) {
      translations.clear();
      for(const [id,text]of saved)translations.set(id,text);
      for(const [id,rendered]of labels){
        const text=translations.get(id)??rendered.originalText;
        rendered.label.textContent=text;
        rendered.branch?.setAttribute('aria-label',`展开或折叠：${text}`);
      }
    },
    setViewLocation(location) {
      const nextPage = location?.pageNumber, top = location?.top;
      if (!doc || !Number.isInteger(nextPage) || nextPage < 1 || nextPage > doc.numPages || !Number.isFinite(top)) return;
      if (nextPage === pageNumber && top === pageTop) return;
      if (clicked?.page === nextPage) {
        if (clicked.top === undefined) clicked.top = top;
        else if (Math.abs(clicked.top - top) > 12) clicked = null;
      } else clicked = null;
      pageNumber = nextPage;
      pageTop = top;
      syncChapter();
    },
    setPage(nextPage) {
      if (!doc || !Number.isInteger(nextPage) || nextPage < 1 || nextPage > doc.numPages) return;
      if (nextPage === pageNumber) return;
      pageNumber = nextPage;
      pageTop = null;
      if (clicked?.page !== nextPage) clicked = null;
      syncChapter();
    },
    setDocument(nextDoc, service, initialPage = 1) {
      ++request;
      ++navigation;
      doc = nextDoc;
      pageIndex = [];
      pageNumber = initialPage;
      pageTop = null;
      clicked = null;
      destinations = new WeakMap();
      outlinePromise = null;
      labels.clear();
      translations.clear();
      linkService = service;
      loaded = false;
      current = null;
      toggle.hidden = true;
      toggle.disabled = true;
      if (toggleTitle === null) toggle.removeAttribute('title');
      else toggle.setAttribute('title', toggleTitle);
      error.textContent = '';
      content.replaceChildren();
      setOpen(false);
      if (doc) void showOutline(true);
    }
  };
};
