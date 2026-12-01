"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { formatUsd } from "@/lib/format";

export interface GravityPlaneLevel {
  id: string;
  kind: "sotp" | "put_wall" | "zero_gamma" | "convert" | "call_wall";
  label: string;
  price: number;
  subtitle: string;
  converted?: boolean;
}

interface MarketGravityThreeSceneProps {
  ticker: string;
  levels: GravityPlaneLevel[];
  simulatedSpot: number;
  liveSpot: number;
  ivTension: number; // 0..100
  selectedPlaneId: string | null;
  onSelectPlane: (id: string | null) => void;
}

interface ProjectedState {
  levels: GravityPlaneLevel[];
  simulatedSpot: number;
  ivTension: number;
  minP: number;
  maxP: number;
}

function priceToWorldY(price: number, minP: number, maxP: number): number {
  const span = Math.max(1, maxP - minP);
  const norm = (price - minP) / span; // 0..1
  return -3.2 + Math.max(-0.15, Math.min(1.18, norm)) * 6.4;
}

export function MarketGravityThreeScene({
  ticker,
  levels,
  simulatedSpot,
  liveSpot,
  ivTension,
  selectedPlaneId,
  onSelectPlane,
}: MarketGravityThreeSceneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const spotLabelRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const bounds = useMemo(() => {
    const allPrices = [
      ...levels.map((l) => l.price),
      simulatedSpot,
      liveSpot,
    ].filter((v) => Number.isFinite(v) && v > 0);
    const rawMin = allPrices.length ? Math.min(...allPrices) : 10;
    const rawMax = allPrices.length ? Math.max(...allPrices) : 40;
    const pad = Math.max(2, (rawMax - rawMin) * 0.16);
    return {
      minP: Math.max(0.5, rawMin - pad),
      maxP: rawMax + pad,
    };
  }, [levels, simulatedSpot, liveSpot]);

  const stateRef = useRef<ProjectedState>({
    levels,
    simulatedSpot,
    ivTension,
    minP: bounds.minP,
    maxP: bounds.maxP,
  });
  stateRef.current = {
    levels,
    simulatedSpot,
    ivTension,
    minP: bounds.minP,
    maxP: bounds.maxP,
  };

  const onSelectRef = useRef(onSelectPlane);
  onSelectRef.current = onSelectPlane;

  // Build Three.js scene once when structural plane IDs or ticker change; update spot/iv smoothly via ref
  const levelKey = useMemo(
    () => `${ticker}:${levels.map((l) => l.id).join("|")}`,
    [ticker, levels],
  );

  useEffect(() => {
    const host = containerRef.current;
    if (!host) return;

    let disposed = false;
    let rafId = 0;
    let resizeObserver: ResizeObserver | null = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let renderer: any = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let controls: any = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let scene: any = null;
    let cleanupPointer: (() => void) | null = null;

    Promise.all([
      import("three"),
      import("three/examples/jsm/controls/OrbitControls.js"),
    ])
      .then(([THREE, { OrbitControls }]) => {
        if (disposed || !containerRef.current) return;

        const w = Math.max(280, host.clientWidth);
        const h = Math.max(320, host.clientHeight);

        try {
          renderer = new THREE.WebGLRenderer({
            antialias: true,
            alpha: false,
            powerPreference: "high-performance",
          });
        } catch {
          setWebglFailed(true);
          return;
        }

        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(w, h);
        renderer.setClearColor(0x050608, 1);
        renderer.domElement.style.display = "block";
        renderer.domElement.style.width = "100%";
        renderer.domElement.style.height = "100%";
        host.innerHTML = "";
        host.appendChild(renderer.domElement);

        scene = new THREE.Scene();
        scene.fog = new THREE.FogExp2(0x050608, 0.036);

        const camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 100);
        const isNarrow = w < 640;
        camera.position.set(isNarrow ? 8.2 : 7.4, 3.0, isNarrow ? 10.6 : 9.4);

        controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.06;
        controls.enablePan = false;
        controls.minDistance = 5.5;
        controls.maxDistance = 18;
        controls.minPolarAngle = 0.35;
        controls.maxPolarAngle = Math.PI * 0.62;
        controls.autoRotate = true;
        controls.autoRotateSpeed = 0.35;

        // Lighting
        const ambient = new THREE.AmbientLight(0xd1d5db, 0.75);
        scene.add(ambient);

        const keyLight = new THREE.DirectionalLight(0xfef3c7, 1.45);
        keyLight.position.set(6, 10, 7);
        scene.add(keyLight);

        const rimLight = new THREE.DirectionalLight(0x10b981, 0.7);
        rimLight.position.set(-7, -3, -5);
        scene.add(rimLight);

        const spotPointLight = new THREE.PointLight(0xf59e0b, 2.1, 9);
        scene.add(spotPointLight);

        // Obsidian base grid
        const grid = new THREE.GridHelper(13, 18, 0x242c3c, 0x121620);
        grid.position.y = -4.2;
        scene.add(grid);

        // Subtle central axis spine
        const spineGeo = new THREE.CylinderGeometry(0.018, 0.018, 7.6, 12);
        const spineMat = new THREE.MeshBasicMaterial({
          color: 0x374151,
          transparent: true,
          opacity: 0.45,
        });
        const spine = new THREE.Mesh(spineGeo, spineMat);
        spine.position.y = 0;
        scene.add(spine);

        // Level planes
        interface PlaneEntry {
          id: string;
          kind: GravityPlaneLevel["kind"];
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          group: any;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          mesh: any;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          mat: any;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          edgeMat: any;
          baseY: number;
          phase: number;
          anchorX: number;
          anchorZ: number;
        }
        const planeEntries: PlaneEntry[] = [];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const pickMeshes: any[] = [];

        const initial = stateRef.current;
        let convertCount = 0;
        initial.levels.forEach((lvl, idx) => {
          const group = new THREE.Group();
          const isSotp = lvl.kind === "sotp";
          const isCall = lvl.kind === "call_wall";
          const isPut = lvl.kind === "put_wall";
          const isConvert = lvl.kind === "convert";

          const colorHex = isCall
            ? 0x10b981
            : isPut
              ? 0xf43f5e
              : isConvert
                ? lvl.converted
                  ? 0x10b981
                  : 0xf59e0b
                : isSotp
                  ? 0xd97706
                  : 0x38bdf8;

          const sizeW = isSotp ? 5.6 : isConvert ? 4.4 : 5.0;
          const sizeD = isSotp ? 5.6 : isConvert ? 4.4 : 5.0;
          const thickness = isSotp ? 0.16 : 0.04;

          const geo = new THREE.BoxGeometry(sizeW, thickness, sizeD);
          const mat = new THREE.MeshStandardMaterial({
            color: colorHex,
            emissive: colorHex,
            emissiveIntensity: isSotp ? 0.18 : 0.25,
            metalness: isSotp ? 0.8 : 0.25,
            roughness: isSotp ? 0.3 : 0.45,
            transparent: !isSotp,
            opacity: isSotp ? 0.94 : 0.2,
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.userData = { planeId: lvl.id };
          group.add(mesh);
          pickMeshes.push(mesh);

          const edgesGeo = new THREE.EdgesGeometry(geo);
          const edgeMat = new THREE.LineBasicMaterial({
            color: colorHex,
            transparent: true,
            opacity: isSotp ? 0.85 : 0.72,
          });
          const edges = new THREE.LineSegments(edgesGeo, edgeMat);
          group.add(edges);

          const startY = priceToWorldY(lvl.price, initial.minP, initial.maxP);
          group.position.y = startY;
          scene.add(group);

          let anchorX = sizeW * 0.42;
          let anchorZ = sizeD * 0.36;
          if (lvl.kind === "put_wall") {
            anchorX = -sizeW * 0.44;
            anchorZ = sizeD * 0.36;
          } else if (lvl.kind === "zero_gamma") {
            anchorX = -sizeW * 0.42;
            anchorZ = -sizeD * 0.34;
          } else if (lvl.kind === "convert") {
            anchorX = convertCount % 2 === 0 ? -sizeW * 0.46 : sizeW * 0.46;
            anchorZ = convertCount % 2 === 0 ? sizeD * 0.42 : -sizeD * 0.42;
            convertCount += 1;
          } else if (lvl.kind === "call_wall") {
            anchorX = sizeW * 0.44;
            anchorZ = sizeD * 0.4;
          }

          planeEntries.push({
            id: lvl.id,
            kind: lvl.kind,
            group,
            mesh,
            mat,
            edgeMat,
            baseY: startY,
            phase: idx * 1.15,
            anchorX,
            anchorZ,
          });
        });

        // Glowing Horizontal Spot Price Beam + Core Orb
        const spotGroup = new THREE.Group();
        const beamGeo = new THREE.CylinderGeometry(0.032, 0.032, 6.2, 16);
        beamGeo.rotateZ(Math.PI * 0.5);
        const beamMat = new THREE.MeshBasicMaterial({
          color: 0xf59e0b,
          transparent: true,
          opacity: 0.92,
        });
        const beam = new THREE.Mesh(beamGeo, beamMat);
        spotGroup.add(beam);

        const haloGeo = new THREE.RingGeometry(0.22, 0.34, 32);
        haloGeo.rotateX(Math.PI * 0.5);
        const haloMat = new THREE.MeshBasicMaterial({
          color: 0xfbbf24,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.75,
        });
        const halo = new THREE.Mesh(haloGeo, haloMat);
        spotGroup.add(halo);

        const orbGeo = new THREE.SphereGeometry(0.18, 24, 24);
        const orbMat = new THREE.MeshStandardMaterial({
          color: 0xfef3c7,
          emissive: 0xf59e0b,
          emissiveIntensity: 1.4,
          roughness: 0.15,
          metalness: 0.3,
        });
        const orb = new THREE.Mesh(orbGeo, orbMat);
        spotGroup.add(orb);

        let currentSpotY = priceToWorldY(initial.simulatedSpot, initial.minP, initial.maxP);
        spotGroup.position.y = currentSpotY;
        scene.add(spotGroup);

        // Raycasting click handler to inspect individual gravity planes
        const raycaster = new THREE.Raycaster();
        const pointer = new THREE.Vector2();
        let downX = 0;
        let downY = 0;

        const onPointerDown = (e: PointerEvent) => {
          downX = e.clientX;
          downY = e.clientY;
          controls.autoRotate = false;
        };

        const onPointerUp = (e: PointerEvent) => {
          const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
          if (dist > 6) return;
          const rect = renderer.domElement.getBoundingClientRect();
          pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointer, camera);
          const hits = raycaster.intersectObjects(pickMeshes, false);
          if (hits.length > 0) {
            const hitId = hits[0].object.userData?.planeId as string | undefined;
            if (hitId) onSelectRef.current(hitId);
          } else {
            onSelectRef.current(null);
          }
        };

        renderer.domElement.addEventListener("pointerdown", onPointerDown);
        renderer.domElement.addEventListener("pointerup", onPointerUp);
        cleanupPointer = () => {
          renderer?.domElement?.removeEventListener("pointerdown", onPointerDown);
          renderer?.domElement?.removeEventListener("pointerup", onPointerUp);
        };

        // ResizeObserver
        resizeObserver = new ResizeObserver((entries) => {
          if (disposed || !renderer) return;
          const rect = entries[0]?.contentRect;
          if (!rect || rect.width < 10 || rect.height < 10) return;
          camera.aspect = rect.width / rect.height;
          camera.updateProjectionMatrix();
          renderer.setSize(rect.width, rect.height);
        });
        resizeObserver.observe(host);

        const tmpVec = new THREE.Vector3();
        const clock = new THREE.Clock();

        const animate = () => {
          if (disposed) return;
          rafId = requestAnimationFrame(animate);

          const elapsed = clock.getElapsedTime();
          const cur = stateRef.current;
          const tensionFactor = 0.4 + (cur.ivTension / 100) * 1.4;

          // Update target Y for levels smoothly & sync convert color flip when Spot crosses strike
          planeEntries.forEach((pe) => {
            const matching = cur.levels.find((l) => l.id === pe.id);
            if (!matching) return;
            const targetBase = priceToWorldY(matching.price, cur.minP, cur.maxP);
            pe.baseY += (targetBase - pe.baseY) * 0.14;

            const amp = pe.kind === "sotp" ? 0.008 : 0.025 * tensionFactor;
            pe.group.position.y = pe.baseY + Math.sin(elapsed * 1.35 + pe.phase) * amp;

            if (pe.kind === "convert") {
              const isItm = cur.simulatedSpot >= matching.price;
              const hex = isItm ? 0x10b981 : 0xf59e0b;
              pe.mat.color.setHex(hex);
              pe.mat.emissive.setHex(hex);
              pe.edgeMat.color.setHex(hex);
              pe.mat.opacity = isItm ? 0.34 : 0.2;
              pe.mat.emissiveIntensity = isItm ? 0.45 : 0.24;
            }
          });

          // Animate Spot Beam toward target height
          const targetSpotY = priceToWorldY(cur.simulatedSpot, cur.minP, cur.maxP);
          currentSpotY += (targetSpotY - currentSpotY) * 0.16;
          spotGroup.position.y = currentSpotY;
          spotPointLight.position.set(0, currentSpotY + 0.1, 0);
          const pulse = 1 + Math.sin(elapsed * 3.1) * (0.08 + (cur.ivTension / 100) * 0.12);
          halo.scale.set(pulse, pulse, pulse);

          controls.update();
          renderer.render(scene, camera);

          // Project crisp HTML labels into viewport coordinates with de-overlap repulsion
          const cw = renderer.domElement.clientWidth;
          const ch = renderer.domElement.clientHeight;
          const padX = cw < 640 ? 74 : 112;

          const projected: Array<{ id: string; sx: number; sy: number }> = [];
          planeEntries.forEach((pe) => {
            const el = labelRefs.current[pe.id];
            if (!el) return;
            tmpVec.set(pe.anchorX, pe.group.position.y, pe.anchorZ);
            tmpVec.project(camera);
            if (tmpVec.z > 1) {
              el.style.opacity = "0";
              return;
            }
            const sx = Math.max(padX, Math.min(cw - padX, (tmpVec.x * 0.5 + 0.5) * cw));
            const sy = Math.max(26, Math.min(ch - 34, (-tmpVec.y * 0.5 + 0.5) * ch));
            projected.push({ id: pe.id, sx, sy });
          });

          // Separate nearby screen labels vertically so close strikes never collide
          projected.sort((a, b) => a.sy - b.sy);
          for (let i = 1; i < projected.length; i += 1) {
            for (let j = 0; j < i; j += 1) {
              const dx = Math.abs(projected[i].sx - projected[j].sx);
              const dy = projected[i].sy - projected[j].sy;
              if (dx < 140 && Math.abs(dy) < 26) {
                projected[i].sy = Math.min(ch - 34, projected[j].sy + 26);
              }
            }
          }

          projected.forEach((p) => {
            const el = labelRefs.current[p.id];
            if (!el) return;
            el.style.opacity = "1";
            el.style.transform = `translate3d(${p.sx.toFixed(1)}px, ${p.sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
          });

          if (spotLabelRef.current) {
            tmpVec.set(0, spotGroup.position.y + 0.22, 0);
            tmpVec.project(camera);
            if (tmpVec.z > 1) {
              spotLabelRef.current.style.opacity = "0";
            } else {
              const sx = Math.max(padX, Math.min(cw - padX, (tmpVec.x * 0.5 + 0.5) * cw));
              const sy = Math.max(24, Math.min(ch - 32, (-tmpVec.y * 0.5 + 0.5) * ch));
              spotLabelRef.current.style.opacity = "1";
              spotLabelRef.current.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
            }
          }
        };

        animate();
      })
      .catch(() => {
        if (!disposed) setWebglFailed(true);
      });

    // Guardrail #1: Complete WebGL, geometry, material, OrbitControls, ResizeObserver & DOM disposal
    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (cleanupPointer) cleanupPointer();
      if (resizeObserver) resizeObserver.disconnect();
      if (controls) controls.dispose();
      if (scene) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        scene.traverse((obj: any) => {
          if (obj.geometry && typeof obj.geometry.dispose === "function") {
            obj.geometry.dispose();
          }
          if (obj.material) {
            if (Array.isArray(obj.material)) {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              obj.material.forEach((m: any) => m && typeof m.dispose === "function" && m.dispose());
            } else if (typeof obj.material.dispose === "function") {
              obj.material.dispose();
            }
          }
        });
      }
      if (renderer) {
        renderer.dispose();
        if (renderer.domElement && renderer.domElement.parentNode) {
          renderer.domElement.parentNode.removeChild(renderer.domElement);
        }
      }
    };
  }, [levelKey]);

  if (webglFailed) {
    return (
      <div className="relative w-full h-full flex items-center justify-center bg-[#050608] p-6">
        <div className="max-w-md w-full rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-2">
          <div className="text-[11px] font-mono uppercase tracking-widest text-amber-400">
            2D Elevation Fallback (WebGL Unavailable)
          </div>
          {levels
            .slice()
            .sort((a, b) => b.price - a.price)
            .map((lvl) => (
              <button
                key={lvl.id}
                type="button"
                onClick={() => onSelectPlane(lvl.id)}
                className="w-full flex items-center justify-between rounded-lg border border-white/10 px-3 py-2 text-xs font-mono hover:bg-white/[0.04]"
              >
                <span className="text-gray-300">{lvl.label}</span>
                <span className="text-amber-300 tabular-nums">{formatUsd(lvl.price)}</span>
              </button>
            ))}
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden select-none bg-[#050608]">
      <div
        ref={containerRef}
        data-testid="gravity-three-canvas-host"
        className="w-full h-full cursor-grab active:cursor-grabbing"
      />

      {/* Crisp 3D-Projected Plane Labels */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {levels.map((lvl) => {
          const isSelected = selectedPlaneId === lvl.id;
          const isConverted = lvl.kind === "convert" && simulatedSpot >= lvl.price;
          const pillTone =
            lvl.kind === "call_wall" || isConverted
              ? "border-emerald-400/50 bg-[#050608]/85 text-emerald-300"
              : lvl.kind === "put_wall"
                ? "border-rose-400/50 bg-[#050608]/85 text-rose-300"
                : lvl.kind === "convert"
                  ? "border-amber-400/50 bg-[#050608]/85 text-amber-300"
                  : lvl.kind === "sotp"
                    ? "border-amber-500/60 bg-[#0B0D11]/95 text-amber-200"
                    : "border-sky-400/40 bg-[#050608]/85 text-sky-300";

          return (
            <button
              key={lvl.id}
              ref={(el) => {
                labelRefs.current[lvl.id] = el;
              }}
              type="button"
              data-testid={`gravity-label-${lvl.id}`}
              onClick={() => onSelectPlane(isSelected ? null : lvl.id)}
              style={{ opacity: 0, willChange: "transform" }}
              className={`pointer-events-auto absolute top-0 left-0 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-mono backdrop-blur-md transition-colors cursor-pointer whitespace-nowrap shadow-lg ${pillTone} ${
                isSelected ? "ring-1 ring-white/50 scale-105" : "hover:border-white/40"
              }`}
            >
              <span className="uppercase tracking-wider">{lvl.label}</span>
              <span className="font-semibold tabular-nums">{formatUsd(lvl.price)}</span>
              {lvl.kind === "convert" && (
                <span className={isConverted ? "text-emerald-400" : "text-gray-400"}>
                  {isConverted ? "ITM" : "OTM"}
                </span>
              )}
            </button>
          );
        })}

        {/* Floating Spot Beam Readout */}
        <div
          ref={spotLabelRef}
          data-testid="gravity-spot-beam-label"
          style={{ opacity: 0, willChange: "transform" }}
          className="absolute top-0 left-0 inline-flex items-center gap-1.5 rounded-full border border-amber-300/75 bg-amber-500/20 px-3 py-0.5 text-[11px] font-mono text-amber-200 shadow-[0_0_24px_rgba(245,158,11,0.45)] backdrop-blur-md whitespace-nowrap"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-amber-300 animate-pulse" />
          <span>SPOT</span>
          <span className="font-bold tabular-nums">{formatUsd(simulatedSpot)}</span>
        </div>
      </div>
    </div>
  );
}
