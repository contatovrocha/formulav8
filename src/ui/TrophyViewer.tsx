/**
 * Troféu de circuito em 3D (GLB feito no Blender): gira sozinho, arrasta para girar.
 * Enquanto o modelo baixa, mostra a prévia renderizada.
 */
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { gltfLoader } from '../game/gltf';
import { trophyGlb, trophyImg } from '../career/trophies';

/** `plate`: linhas escritas na placa da base (Lenda da Casa: nome, equipe, dedicatória). */
export function TrophyViewer({ id, plate }: { id: string; plate?: string[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let alive = true;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(renderer);
    const env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(-2, 3, 3); scene.add(key);
    const rim = new THREE.DirectionalLight(0xffa060, 1.2); rim.position.set(2, 2, -3); scene.add(rim);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
    const pivot = new THREE.Group(); scene.add(pivot);
    let h = 1.5;
    const fit = () => {
      const w = el.clientWidth || 300, hh = el.clientHeight || 300;
      renderer.setSize(w, hh, false); cam.aspect = w / hh;
      const d = (h * 0.62) / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) / Math.min(1, cam.aspect * 1.05);
      cam.position.set(0, h * 0.55, d); cam.lookAt(0, h * 0.5, 0); cam.updateProjectionMatrix();
    };
    gltfLoader().load(trophyGlb(id), (g) => {
      if (!alive) return;
      const b = new THREE.Box3().setFromObject(g.scene);
      h = b.max.y - b.min.y;
      g.scene.position.y -= b.min.y;
      pivot.add(g.scene);
      const pl = plate?.length ? g.scene.getObjectByName('Placa') : null;
      if (pl) { // texto da placa numa textura de canvas, colada na frente da placa
        const ry = pivot.rotation.y; pivot.rotation.y = 0; pivot.updateMatrixWorld(true);
        const pb = new THREE.Box3().setFromObject(pl);
        pivot.rotation.y = ry;
        const W = 1024, H = Math.round(W * (pb.max.y - pb.min.y) / (pb.max.x - pb.min.x));
        const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
        const c2 = cv.getContext('2d')!;
        c2.fillStyle = '#16171b'; c2.textAlign = 'center'; c2.textBaseline = 'middle';
        const sizes = [0.3, 0.15, 0.11];
        plate!.slice(0, 3).forEach((t, i) => {
          c2.font = `${i === 0 ? 800 : 600} ${Math.round(H * sizes[i])}px Archivo, Arial, sans-serif`;
          c2.fillText(t, W / 2, H * [0.33, 0.62, 0.82][i], W * 0.92);
        });
        const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(pb.max.x - pb.min.x, pb.max.y - pb.min.y), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
        plane.position.set((pb.min.x + pb.max.x) / 2, (pb.min.y + pb.max.y) / 2 - g.scene.position.y, pb.max.z + 0.0015);
        g.scene.add(plane);
      }
      fit(); setReady(true);
    });
    // girar: sozinho, ou arrastando (mouse e dedo)
    let rot = -0.5, vel = 0.5, drag: number | null = null, last = performance.now(), idle = 0;
    const down = (e: PointerEvent) => { drag = e.clientX; idle = 0; el.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => { if (drag === null) return; const dx = e.clientX - drag; drag = e.clientX; rot += dx * 0.012; vel = dx * 0.6; };
    const up = () => { drag = null; };
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    const ro = new ResizeObserver(fit); ro.observe(el); fit();
    let raf = 0;
    const tick = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000); last = t;
      if (drag === null) { idle += dt; vel += ((idle > 1.2 ? 0.5 : 0) - vel) * Math.min(1, dt * 2); rot += vel * dt; }
      pivot.rotation.y = rot;
      renderer.render(scene, cam);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      alive = false; cancelAnimationFrame(raf); ro.disconnect();
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          (Array.isArray(m.material) ? m.material : [m.material]).forEach((mt) => {
            Object.values(mt).forEach((v) => { if (v instanceof THREE.Texture) v.dispose(); });
            mt.dispose();
          });
        }
      });
      env.dispose(); pm.dispose(); renderer.dispose(); renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [id, plate?.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="tro-3d" ref={box}>
      {!ready && <img src={trophyImg(id)} alt="" />}
    </div>
  );
}
