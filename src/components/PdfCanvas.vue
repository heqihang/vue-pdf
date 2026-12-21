<!-- PDF.js 独占 viewer 内部 DOM；不要在 viewer 内使用 v-for/v-html。 -->
<template>
<div class="main" id="mainArea">
    <div class="empty" id="empty">
        <div class="empty-icon">📑</div>
        <div>请上传或拖拽 PDF 文件查看</div>
    </div>
    <div class="loading-overlay" id="loadingOverlay">
        <div class="loading-spinner"></div>
        <div class="loading-text">正在读取文件，请稍候…</div>
    </div>
    <aside class="pdf-outline" id="pdfOutline" aria-labelledby="pdfOutlineTitle" hidden>
        <div class="pdf-outline-header">
            <h2 id="pdfOutlineTitle">文档大纲</h2>
            <button class="pdf-outline-close" type="button" aria-label="关闭文档大纲">✕</button>
        </div>
        <div class="pdf-outline-error" role="status"></div>
        <nav class="pdf-outline-content" aria-label="文档书签"></nav>
    </aside>
    <div class="viewerContainer show-span-boundaries" id="viewerContainer" tabindex="0" aria-label="PDF 编辑区">
        <div id="viewer" class="pdfViewer"></div>
    </div>
</div>
</template>
