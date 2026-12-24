import { useEffect, useRef } from 'react';
import { isCalm } from './Preferences.tsx';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/** Red cell cross-section from Evans and Fung (1972): the biconcave shape measured in real blood. */
function cellGeometry() {
  const height = (r: number) => 0.5 * Math.sqrt(Math.max(0, 1 - r * r)) * (0.207 + 2.003 * r * r - 1.123 * r ** 4) * 0.92;
  const n = 26;
  const rim = Array.from({ length: n + 1 }, (_, i) => Math.sin((i / n) * Math.PI / 2));
  const points = [...rim.map((r) => new THREE.Vector2(r, -height(r))), ...rim.slice(0, -1).reverse().map((r) => new THREE.Vector2(r, height(r)))];
  const g = new THREE.LatheGeometry(points, 72);
  return g;
}

interface Cell { x: number; y: number; z: number; s: number; rx: number; ry: number; rz: number; vx: number; vr: number }
/** Drifting red cells. Loads after the page, stops when off screen, and stays a still picture if motion is unwelcome. */
export default function Cells({ count = 46, onReady, onSlow }: { count?: number; onReady: () => void; onSlow: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current!;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' }); } catch { return; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    el.append(renderer.domElement);
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog('#0a1626', 8, 25);
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 60);
    camera.position.z = 12;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.05).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.24;
    const key = new THREE.DirectionalLight('#ffe9e2', 3); key.position.set(4, 7, 8);
    const rim = new THREE.DirectionalLight('#ff4a5f', 4.5); rim.position.set(-8, -3, -5);
    const cool = new THREE.DirectionalLight('#5f9dff', 1.6); cool.position.set(9, -4, -6);
    scene.add(key, rim, cool);
    const geometry = cellGeometry();
    const material = new THREE.MeshPhysicalMaterial({ color: '#9c0a1e', roughness: 0.4, clearcoat: 0.7, clearcoatRoughness: 0.28, sheen: 0.55, sheenColor: new THREE.Color('#ff4257'), sheenRoughness: 0.5 });
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    scene.add(mesh);
    let seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const cells: Cell[] = Array.from({ length: count }, (_, i) => {
      // Three large cells in front set the scene. The rest fill the depth, denser to the right.
      const front = [[3.5, 0.3, 4.1, 1.45, 1.05, 0.2], [6.3, -2.6, 2.6, 1.3, 0.4, 0.9], [6.9, 3.1, 0.6, 1.35, 1.3, -0.5]][i];
      if (front) return { x: front[0]!, y: front[1]!, z: front[2]!, s: front[3]!, rx: front[4]!, ry: 0, rz: front[5]!, vx: 0.05, vr: 0.09 };
      return { x: -9 + 21 * rnd() ** 0.62, y: (rnd() - 0.5) * 13, z: -13 + rnd() * 13, s: 0.75 + rnd() * 0.45, rx: rnd() * 6, ry: rnd() * 6, rz: rnd() * 6, vx: 0.12 + rnd() * 0.22, vr: 0.08 + rnd() * 0.25 };
    });
    const dummy = new THREE.Object3D();
    const place = (time: number, dt: number) => {
      cells.forEach((c, i) => {
        c.x -= i > 2 ? c.vx * dt : 0;
        if (c.x < -14) c.x = 14;
        const sway = i > 2 ? 0 : Math.sin(time * 0.35 + i * 2) * 0.16;
        dummy.position.set(c.x, c.y + sway + Math.sin(time * 0.3 + i) * 0.1, c.z);
        dummy.rotation.set(c.rx + time * c.vr, c.ry + time * c.vr * 0.7, c.rz);
        dummy.scale.setScalar(c.s);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    };
    const size = () => {
      const { clientWidth: w, clientHeight: h } = el;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      // On narrow screens the group moves to the middle and back, so text stays readable.
      mesh.position.set(w < 900 ? -2.6 : 0, w < 900 ? -1.6 : 0, w < 900 ? -3 : 0);
      camera.updateProjectionMatrix();
    };
    size();
    const target = { x: 0, y: 0 };
    const move = (e: PointerEvent) => { target.x = (e.clientX / innerWidth - 0.5) * 0.9; target.y = (e.clientY / innerHeight - 0.5) * -0.6; };
    let frame = 0; let visible = true; let last = 0; let time = 0; let frames = 0; let spent = 0;
    const still = isCalm();
    const draw = (now: number) => {
      // A machine below about 20 frames per second goes back to the picture, so the page itself never lags.
      if (++frames > 3) spent += now - last;
      if (frames === 12 && spent / 9 > 50) { onSlow(); return; }
      frame = requestAnimationFrame(draw);
      const dt = Math.min(0.05, (now - last) / 1000); last = now; time += dt;
      place(time, dt);
      camera.position.x += (target.x - camera.position.x) * 0.04;
      camera.position.y += (target.y - camera.position.y) * 0.04;
      camera.lookAt(camera.position.x * 0.4, camera.position.y * 0.4, 0);
      renderer.render(scene, camera);
    };
    const run = () => { cancelAnimationFrame(frame); if (visible && !document.hidden && !still) { last = performance.now(); frame = requestAnimationFrame(draw); } };
    place(0, 0);
    renderer.render(scene, camera);
    onReady();
    run();
    const seen = new IntersectionObserver(([e]) => { visible = e!.isIntersecting; run(); });
    seen.observe(el);
    const resized = new ResizeObserver(() => { size(); renderer.render(scene, camera); });
    resized.observe(el);
    addEventListener('pointermove', move, { passive: true });
    document.addEventListener('visibilitychange', run);
    return () => {
      cancelAnimationFrame(frame); seen.disconnect(); resized.disconnect(); removeEventListener('pointermove', move); document.removeEventListener('visibilitychange', run);
      geometry.dispose(); material.dispose(); env.dispose(); pmrem.dispose(); mesh.dispose(); renderer.dispose(); renderer.domElement.remove();
    };
  }, [count]);
  return <div ref={box} className="absolute inset-0" />;
}
