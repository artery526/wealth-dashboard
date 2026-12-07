(function () {
  'use strict';
  var dialog, frame, loading, opener;
  var readerOrigin = 'https://wall-admin.ark-os26.cc';

  function ensureReader() {
    if (dialog) return;
    dialog = document.createElement('dialog');
    dialog.id = 'wangfu-pinned-reader';
    dialog.className = 'wangfu-pinned-reader';
    dialog.setAttribute('aria-labelledby', 'wangfu-pinned-reader-title');
    var header = document.createElement('div');
    header.className = 'pinned-reader-head';
    var title = document.createElement('h2');
    title.id = 'wangfu-pinned-reader-title';
    title.textContent = '⭐ 王府星號文章';
    var close = document.createElement('button');
    close.type = 'button';
    close.textContent = '關閉';
    close.setAttribute('aria-label', '關閉王府星號文章');
    close.addEventListener('click', function () { dialog.close(); });
    header.append(title, close);
    loading = document.createElement('div');
    loading.className = 'pinned-reader-loading';
    loading.setAttribute('role', 'status');
    loading.textContent = '正在讀取王府星號文章…';
    frame = document.createElement('iframe');
    frame.id = 'wangfu-pinned-reader-frame';
    frame.title = '王府星號文章唯讀內容';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.addEventListener('load', function () { if (dialog.open) loading.hidden = true; });
    dialog.append(header, loading, frame);
    document.body.appendChild(dialog);
    dialog.addEventListener('click', function (event) { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', function () {
      frame.src = 'about:blank';
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    });
    window.addEventListener('message', function (event) {
      if (event.origin !== readerOrigin || event.source !== frame.contentWindow) return;
      if (event.data && event.data.type === 'arkos-pinned-reader-close' && dialog.open) dialog.close();
    });
  }

  window.openWangfuPinnedReader = function (event) {
    if (event) { event.preventDefault(); event.stopPropagation(); }
    ensureReader();
    if (dialog.open) return;
    opener = event && event.currentTarget || document.activeElement;
    loading.hidden = false;
    frame.src = readerOrigin + '/admin/pinned-reader?opened=' + Date.now() + '&parentOrigin=' + encodeURIComponent(window.location.origin);
    dialog.showModal();
  };
})();
