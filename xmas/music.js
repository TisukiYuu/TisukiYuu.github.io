(() => {
  const local = document.getElementById('soundtrack');
  const button = document.getElementById('sound-toggle');
  const sharedAudio = document.documentElement.dataset.previewAudio === 'true' && window.frameElement
    ? window.parent.noelPreviewAudio : null;
  const audio = sharedAudio || local;
  local.volume = 0.5;
  const listeners = new AbortController();

  function update() {
    const audible = !audio.paused && !audio.muted;
    button.textContent = audible ? '静音' : audio.paused ? '播放音乐' : '开启声音';
    button.setAttribute('aria-label', audible ? '关闭背景音乐' : '开启背景音乐');
  }

  function startMusic() {
    audio.play().catch(update);
  }

  button.addEventListener('click', () => {
    if (!audio.paused && !audio.muted) {
      audio.muted = true;
    } else {
      audio.muted = false;
      startMusic();
    }
    update();
  });

  for (const event of ['play', 'playing', 'pause', 'volumechange', 'error']) {
    audio.addEventListener(event, update, { signal: listeners.signal });
  }
  window.addEventListener('pagehide', () => listeners.abort(), { once: true });
  update();
})();
