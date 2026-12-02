(() => {
  const dialog = document.querySelector('.guide-preview');
  if (typeof dialog?.showModal !== 'function') return;

  const title = document.getElementById('guide-preview-title');
  const zoom = dialog.querySelector('.guide-preview-zoom');
  const image = dialog.querySelector('.guide-preview-image');
  const viewer = dialog.querySelector('.guide-preview-scroll');
  let opener;

  function setZoom(expanded) {
    image.classList.toggle('is-zoomed', expanded);
    zoom.setAttribute('aria-pressed', String(expanded));
    zoom.textContent = expanded ? 'Vừa màn hình' : 'Phóng to';
    if (!expanded) viewer.scrollTo(0, 0);
  }

  for (const link of document.querySelectorAll('.guide-figure a')) {
    const thumbnail = link.querySelector('img');
    const name = link.closest('figure').querySelector('figcaption strong').textContent;
    link.setAttribute('aria-label', `Phóng to ảnh · ${name}`);
    link.querySelector('.guide-image-zoom').textContent = 'Phóng to ảnh';
    link.addEventListener('click', event => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      opener = link;
      title.textContent = name;
      image.alt = thumbnail.alt;
      image.width = Number(thumbnail.getAttribute('width'));
      image.height = Number(thumbnail.getAttribute('height'));
      image.style.setProperty('--guide-image-width', `${image.width}px`);
      image.src = link.href;
      dialog.showModal();
      setZoom(false);
    });
  }

  zoom.addEventListener('click', () => setZoom(zoom.getAttribute('aria-pressed') === 'false'));
  dialog.addEventListener('close', () => opener?.focus({ preventScroll: true }));
})();
