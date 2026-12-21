export const createPdfOutline = ({ document, toggle, panel, viewer }) => {
  const content = panel.querySelector('.pdf-outline-content');
  let doc, linkService, request = 0, navigation = 0, loaded = false, current;
  let outlinePromise;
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
      rows.push({id, text: translations.get(id) ?? originalTitle(item), canBeTranslated: true, isOutline: true});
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
  const list = (items, parent = 'outline') => {
    const group = document.createElement('ul');
    for (const [index, item] of items.entries()) {
      const id = entryId(parent, index);
      const li = document.createElement('li');
      const row = document.createElement('div');
      row.className = 'pdf-outline-row';
      const title = translations.get(id) ?? originalTitle(item);
      let branch;
      const children = item.items || [];
      if (children.length) {
        branch = document.createElement('button');
        branch.type = 'button';
        branch.className = 'pdf-outline-branch';
        branch.textContent = '›';
        branch.setAttribute('aria-label', `展开或折叠：${title}`);
        branch.setAttribute('aria-expanded', 'false');
        branch.addEventListener('click', () => {
          const expand = branch.getAttribute('aria-expanded') === 'false';
          branch.setAttribute('aria-expanded', String(expand));
          if (!row.nextElementSibling) li.append(list(children, id));
          row.nextElementSibling.hidden = !expand;
        });
        row.append(branch);
      }
      const label = document.createElement(item.dest != null ? 'button' : 'span');
      label.className = 'pdf-outline-label';
      label.textContent = title;
      labels.set(id, { label, branch });
      if (item.dest != null) {
        label.type = 'button';
        label.addEventListener('click', async () => {
          const service = linkService;
          const active = doc;
          const sequence = ++navigation;
          try {
            const dest = typeof item.dest === 'string' ? await active.getDestination(item.dest) : item.dest;
            if (sequence !== navigation || active !== doc) return;
            if (!Array.isArray(dest)) throw new Error('无效书签');
            const [ref, ...position] = dest;
            const index = Number.isInteger(ref) ? ref : await active.getPageIndex(ref);
            if (sequence !== navigation || active !== doc) return;
            if (!Number.isInteger(index) || index < 0 || index >= active.numPages) throw new Error('无效页码');
            await service.goToDestination([index, ...position]);
            if (sequence !== navigation || active !== doc) return;
            current?.removeAttribute('aria-current');
            label.setAttribute('aria-current', 'location');
            current = label;
          } catch {
            if (sequence === navigation && active === doc) error.textContent = '无法跳转到此书签。';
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
  toggle.addEventListener('click', async () => {
    if (!doc) return;
    const open = panel.hidden;
    setOpen(open);
    if (!open || loaded) return;
    loaded = true;
    const seq = ++request;
    message('正在读取大纲…');
    try {
      const items = await read();
      if (seq !== request) return;
      if (items?.length) content.replaceChildren(list(items));
      else message('此 PDF 没有内置书签。');
    } catch {
      if (seq !== request) return;
      loaded = false;
      message('无法读取文档大纲。关闭后可重试。');
    }
  });
  panel.querySelector('.pdf-outline-close').addEventListener('click', () => {
    setOpen(false);
    toggle.focus();
  });
  return {
    segments: outlineSegments,
    snapshotTranslations: () => [...translations],
    async prepareTranslations(segments) {
      const entries = new Map((await outlineSegments()).map(row => [row.id, row.text]));
      return new Map(segments.filter(row => entries.has(row.id) && typeof row.text === 'string' && row.text.trim() && row.text !== entries.get(row.id)).map(row => [row.id, row.text]));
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
    setDocument(nextDoc, service) {
      ++request;
      ++navigation;
      doc = nextDoc;
      outlinePromise = null;
      labels.clear();
      translations.clear();
      linkService = service;
      loaded = false;
      current = null;
      toggle.disabled = !doc;
      error.textContent = '';
      content.replaceChildren();
      setOpen(false);
    }
  };
};
