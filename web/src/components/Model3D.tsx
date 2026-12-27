import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

/** Neutral can-shaped model driven by firmware-fused orientation. Yaw is relative. */
export default function Model3D({ roll, pitch, yaw }: { roll: number | null; pitch: number | null; yaw: number | null }) {
  const el = useRef<HTMLDivElement>(null);
  const target = useRef(new THREE.Quaternion());
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const host = el.current!;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { setFailed(true); return; }
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
    camera.position.set(3.2, 2.4, 3.6);
    camera.lookAt(0, 0, 0);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x223355, 2.2));
    const geo = new THREE.BoxGeometry(1.8, 0.6, 1.2);
    const faces = [0x3b82f6, 0x1e3a8a, 0x22d3ee, 0x0e7490, 0x64748b, 0x334155].map((color) => new THREE.MeshStandardMaterial({ color }));
    const box = new THREE.Mesh(geo, faces);
    box.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0xe6edf7 })));
    box.add(new THREE.AxesHelper(1.6));
    scene.add(box, new THREE.GridHelper(5, 10, 0x22324f, 0x22324f).translateY(-1.3));
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    host.appendChild(renderer.domElement);
    const resize = () => {
      renderer.setSize(host.clientWidth, host.clientHeight);
      camera.aspect = host.clientWidth / host.clientHeight;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    renderer.setAnimationLoop(() => { box.quaternion.slerp(target.current, 0.08); renderer.render(scene, camera); });
    return () => {
      observer.disconnect(); renderer.setAnimationLoop(null); geo.dispose(); faces.forEach((f) => f.dispose()); renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  useEffect(() => {
    // Sensor frame (Z up) to Three.js (Y up): roll about X, pitch about -Z, yaw about Y.
    const r = THREE.MathUtils.degToRad(roll ?? 0), p = THREE.MathUtils.degToRad(pitch ?? 0), y = THREE.MathUtils.degToRad(yaw ?? 0);
    target.current.setFromEuler(new THREE.Euler(r, y, -p, 'YZX'));
  }, [roll, pitch, yaw]);

  return (
    <div>
      <div ref={el} className="h-72 w-full" role="img" aria-label={roll === null ? 'Orientation unavailable' : `Orientation roll ${roll} pitch ${pitch} yaw ${yaw}`}>
        {failed && <p className="pt-24 text-center text-sm text-muted">3D view is not available in this browser.</p>}
      </div>
      <p className="text-xs text-muted">{roll === null ? 'No orientation data. ' : ''}Yaw is relative to power-on and drifts: the MPU6050 has no magnetometer, so there is no compass heading.</p>
    </div>
  );
}
