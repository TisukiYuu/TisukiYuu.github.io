const noelPhotoFrames = (() => {
  const data = document.getElementById('tree-photos');
  const photos = data ? JSON.parse(data.textContent) : [];

  function photoFactory() {
    const loader = new THREE.TextureLoader();
    const face = new THREE.PlaneGeometry(1, 1);
    const edge = new THREE.MeshStandardMaterial({ color: 0xc39b63, metalness: 0.36, roughness: 0.48 });
    return photo => {
      const group = new THREE.Group();
      group.name = 'photo-frame';
      const width = 0.53 * Math.min(1, Math.max(0.70, photo.aspect));
      const height = 0.53 * Math.min(1, Math.max(0.70, 1 / photo.aspect));
      const centerY = -height / 2;
      const surround = new THREE.Mesh(new THREE.BoxGeometry(width + 0.042, height + 0.042, 0.035), edge);
      surround.position.y = centerY;
      group.add(surround);
      const mount = new THREE.Mesh(new THREE.BoxGeometry(width + 0.008, height + 0.008, 0.038),
        new THREE.MeshBasicMaterial({ color: 0xfff2dd }));
      mount.position.y = centerY;
      group.add(mount);
      const imageWidth = Math.min(width - 0.038, (height - 0.04) * photo.aspect);
      const imageHeight = imageWidth / photo.aspect;
      const texture = loader.load(photo.src);
      texture.colorSpace = THREE.SRGBColorSpace;
      const print = new THREE.MeshBasicMaterial({ map: texture });
      for (const side of [-1, 1]) {
        const image = new THREE.Mesh(face, print);
        image.name = 'photo-print';
        image.position.set(0, centerY + 0.003, side * 0.020);
        image.scale.set(imageWidth, imageHeight, 1);
        image.rotation.y = side === 1 ? 0 : Math.PI;
        group.add(image);
      }
      return group;
    };
  }

  const makeFrame = photos.length ? photoFactory() : null;
  const thread = photos.length ? new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.085, 0)
  ]) : null;
  const threadMaterial = photos.length ? new THREE.LineBasicMaterial({ color: 0xc6a46b }) : null;

  function hang(photo, scene) {
    const holder = new THREE.Group();
    holder.add(makeFrame(photo), new THREE.LineSegments(thread, threadMaterial));
    holder.visible = false;
    scene.add(holder);
    return holder;
  }

  return { photos, makeFrame, hang };
})();
