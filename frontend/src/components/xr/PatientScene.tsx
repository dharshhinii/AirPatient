"use client";

import { useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Html, OrbitControls, RoundedBox } from "@react-three/drei";
import { XR, XRDomOverlay, createXRStore } from "@react-three/xr";
import * as THREE from "three";

const xrStore = createXRStore();

interface PatientSceneProps {
  patientName: string;
  emotion: string;
  posture: string;
  mouthOpenRef: React.MutableRefObject<number>;
  onPinClick: (examKey: string) => void;
  activeMode: "web3d" | "ar" | "vr";
  onModeChange: (mode: "web3d" | "ar" | "vr") => void;
}

function VirtualPatientAvatar({
  emotion,
  posture,
  mouthOpenRef,
  onPinClick,
}: {
  emotion: string;
  posture: string;
  mouthOpenRef: React.MutableRefObject<number>;
  onPinClick: (examKey: string) => void;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const chestRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const jawRef = useRef<THREE.Mesh>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftBrowRef = useRef<THREE.Mesh>(null);
  const rightBrowRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    const isGuarding = posture === "guarding_abdomen";
    const isWinces = emotion === "wince" || emotion === "distressed" || emotion === "anxious";

    // Subtle idle breathing & torso hunch when guarding RLQ pain
    if (chestRef.current) {
      const breathRate = posture === "labored_breathing" ? 4.2 : 1.7;
      const breath = Math.sin(t * breathRate) * 0.014;
      chestRef.current.position.y = 1.15 + breath;
      chestRef.current.rotation.x = THREE.MathUtils.lerp(
        chestRef.current.rotation.x,
        isGuarding ? 0.14 : 0.02,
        0.08
      );
    }

    // Subtle head idle + pain tilt
    if (headRef.current) {
      headRef.current.rotation.y = Math.sin(t * 0.6) * 0.06;
      headRef.current.rotation.z = THREE.MathUtils.lerp(
        headRef.current.rotation.z,
        isWinces ? -0.09 : 0,
        0.08
      );
    }

    // 60 FPS Viseme Jaw/Mouth Lip-Sync
    if (jawRef.current) {
      const targetOpen = THREE.MathUtils.clamp(mouthOpenRef.current, 0, 1);
      const currentScaleY = jawRef.current.scale.y;
      const desiredScaleY = 0.25 + targetOpen * 1.45;
      jawRef.current.scale.y = THREE.MathUtils.lerp(currentScaleY, desiredScaleY, 0.35);
      jawRef.current.position.y = -0.065 - targetOpen * 0.025;
    }

    // Right arm moves over Right Lower Quadrant (RLQ) when guarding_abdomen
    if (rightArmRef.current) {
      rightArmRef.current.rotation.z = THREE.MathUtils.lerp(
        rightArmRef.current.rotation.z,
        isGuarding ? -0.68 : -0.15,
        0.08
      );
      rightArmRef.current.rotation.x = THREE.MathUtils.lerp(
        rightArmRef.current.rotation.x,
        isGuarding ? -0.75 : -0.25,
        0.08
      );
    }

    // Brow furrowing for pain/anxiety
    const browTilt = isWinces ? 0.22 : 0.0;
    if (leftBrowRef.current && rightBrowRef.current) {
      leftBrowRef.current.rotation.z = THREE.MathUtils.lerp(
        leftBrowRef.current.rotation.z,
        -browTilt,
        0.12
      );
      rightBrowRef.current.rotation.z = THREE.MathUtils.lerp(
        rightBrowRef.current.rotation.z,
        browTilt,
        0.12
      );
    }
  });

  const skinColor = "#d99b78";
  const gownColor = "#1e3a5f";
  const pantsColor = "#1e293b";

  return (
    <group ref={rootRef} position={[0, -0.35, 0]}>
      {/* Exam Stool / Bed Base */}
      <RoundedBox args={[0.9, 0.1, 0.7]} radius={0.04} position={[0, 0.45, -0.05]}>
        <meshStandardMaterial color="#0f172a" roughness={0.6} />
      </RoundedBox>
      <mesh position={[0, 0.22, -0.05]}>
        <cylinderGeometry args={[0.07, 0.12, 0.45, 20]} />
        <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.4} />
      </mesh>

      {/* Pelvis & Seated Legs */}
      <RoundedBox args={[0.42, 0.2, 0.3]} radius={0.06} position={[0, 0.6, 0]}>
        <meshStandardMaterial color={pantsColor} roughness={0.8} />
      </RoundedBox>
      <RoundedBox args={[0.16, 0.16, 0.48]} radius={0.05} position={[-0.13, 0.56, 0.25]}>
        <meshStandardMaterial color={pantsColor} roughness={0.8} />
      </RoundedBox>
      <RoundedBox args={[0.16, 0.16, 0.48]} radius={0.05} position={[0.13, 0.56, 0.25]}>
        <meshStandardMaterial color={pantsColor} roughness={0.8} />
      </RoundedBox>

      {/* Torso + Head Group */}
      <group ref={chestRef} position={[0, 1.15, 0]}>
        <RoundedBox args={[0.46, 0.58, 0.28]} radius={0.08} position={[0, -0.18, 0]}>
          <meshStandardMaterial color={gownColor} roughness={0.7} />
        </RoundedBox>

        {/* Neck */}
        <mesh position={[0, 0.17, 0]}>
          <cylinderGeometry args={[0.07, 0.08, 0.14, 20]} />
          <meshStandardMaterial color={skinColor} roughness={0.55} />
        </mesh>

        {/* Head & Facial Rig */}
        <group ref={headRef} position={[0, 0.34, 0.01]}>
          <mesh>
            <sphereGeometry args={[0.165, 32, 32]} />
            <meshStandardMaterial color={skinColor} roughness={0.5} />
          </mesh>
          {/* Hair Cap */}
          <mesh position={[0, 0.045, -0.02]}>
            <sphereGeometry args={[0.169, 24, 24, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
            <meshStandardMaterial color="#18181b" roughness={0.85} />
          </mesh>
          {/* Eyes */}
          <mesh position={[-0.055, 0.02, 0.142]}>
            <sphereGeometry args={[0.018, 16, 16]} />
            <meshStandardMaterial color="#0f172a" />
          </mesh>
          <mesh position={[0.055, 0.02, 0.142]}>
            <sphereGeometry args={[0.018, 16, 16]} />
            <meshStandardMaterial color="#0f172a" />
          </mesh>
          {/* Expressive Brows */}
          <mesh ref={leftBrowRef} position={[-0.055, 0.052, 0.148]}>
            <boxGeometry args={[0.045, 0.01, 0.012]} />
            <meshStandardMaterial color="#18181b" />
          </mesh>
          <mesh ref={rightBrowRef} position={[0.055, 0.052, 0.148]}>
            <boxGeometry args={[0.045, 0.01, 0.012]} />
            <meshStandardMaterial color="#18181b" />
          </mesh>
          {/* Nose */}
          <mesh position={[0, -0.01, 0.162]}>
            <coneGeometry args={[0.018, 0.045, 12]} />
            <meshStandardMaterial color="#c98863" roughness={0.5} />
          </mesh>
          {/* Animated Viseme Mouth */}
          <mesh ref={jawRef} position={[0, -0.065, 0.148]} scale={[1, 0.25, 1]}>
            <boxGeometry args={[0.065, 0.032, 0.02]} />
            <meshStandardMaterial color="#451a1a" roughness={0.6} />
          </mesh>

          {/* Vitals Pin */}
          <Html position={[0.24, 0.12, 0]} center distanceFactor={2.6}>
            <button
              type="button"
              onClick={() => onPinClick("vitals")}
              className="whitespace-nowrap rounded-full border border-sky-400/60 bg-slate-950/90 px-2.5 py-1 text-[11px] font-medium text-sky-300 shadow-lg transition hover:bg-sky-500 hover:text-slate-950"
            >
              ● Check Vitals
            </button>
          </Html>
        </group>

        {/* Left Arm */}
        <group position={[-0.29, 0.04, 0]} rotation={[0.25, 0, 0.12]}>
          <RoundedBox args={[0.1, 0.42, 0.1]} radius={0.04} position={[0, -0.18, 0.05]}>
            <meshStandardMaterial color={gownColor} roughness={0.7} />
          </RoundedBox>
        </group>

        {/* Right Arm (Animates to RLQ for guarding_abdomen) */}
        <group ref={rightArmRef} position={[0.29, 0.04, 0]}>
          <RoundedBox args={[0.1, 0.42, 0.1]} radius={0.04} position={[0, -0.18, 0.08]}>
            <meshStandardMaterial color={gownColor} roughness={0.7} />
          </RoundedBox>
        </group>

        {/* Chest Auscultation Pin */}
        <Html position={[-0.14, -0.05, 0.18]} center distanceFactor={2.6}>
          <button
            type="button"
            onClick={() => onPinClick("heart_sounds")}
            className="whitespace-nowrap rounded-full border border-emerald-400/60 bg-slate-950/90 px-2.5 py-1 text-[11px] font-medium text-emerald-300 shadow-lg transition hover:bg-emerald-400 hover:text-slate-950"
          >
            ● Heart Sounds
          </button>
        </Html>

        {/* RLQ Abdomen Palpation Pin */}
        <Html position={[0.12, -0.34, 0.18]} center distanceFactor={2.6}>
          <button
            type="button"
            onClick={() => onPinClick("abdomen_palpation")}
            className="whitespace-nowrap rounded-full border border-amber-400/60 bg-slate-950/90 px-2.5 py-1 text-[11px] font-medium text-amber-300 shadow-lg transition hover:bg-amber-400 hover:text-slate-950"
          >
            ● Palpate RLQ
          </button>
        </Html>
      </group>
    </group>
  );
}

export default function PatientScene({
  patientName,
  emotion,
  posture,
  mouthOpenRef,
  onPinClick,
  activeMode,
  onModeChange,
}: PatientSceneProps) {
  const [xrNote, setXrNote] = useState<string>("");

  const handleEnterXR = async (mode: "ar" | "vr") => {
    setXrNote("");
    try {
      const session = mode === "ar" ? await xrStore.enterAR() : await xrStore.enterVR();
      if (!session) {
        setXrNote(
          mode === "ar"
            ? "WebXR AR requires ARCore Chrome on Android. Running interactive 3D orbit view."
            : "No WebXR VR headset detected. Running interactive 3D orbit view."
        );
      } else {
        onModeChange(mode);
      }
    } catch {
      setXrNote("WebXR session unavailable on this browser; using 3D Orbit View.");
    }
  };

  return (
    <div className="relative h-full min-h-[420px] w-full overflow-hidden rounded-2xl border border-[var(--ab-border)] bg-gradient-to-b from-slate-950 via-[#070d1a] to-slate-950">
      {/* Top HUD Overlay */}
      <div className="pointer-events-none absolute left-4 right-4 top-4 z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-white/10 bg-slate-950/80 px-3 py-1.5 backdrop-blur-md">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          <span className="text-xs font-semibold text-white">{patientName}</span>
          <span className="rounded-md bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-300">
            {emotion.replace(/_/g, " ")}
          </span>
          <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-[10px] font-medium text-indigo-300">
            {posture.replace(/_/g, " ")}
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleEnterXR("ar")}
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              activeMode === "ar"
                ? "border-sky-400 bg-sky-400 text-slate-950"
                : "border-white/15 bg-slate-950/80 text-slate-200 hover:border-sky-400/50"
            }`}
          >
            Mobile AR
          </button>
          <button
            type="button"
            onClick={() => void handleEnterXR("vr")}
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              activeMode === "vr"
                ? "border-indigo-400 bg-indigo-400 text-slate-950"
                : "border-white/15 bg-slate-950/80 text-slate-200 hover:border-indigo-400/50"
            }`}
          >
            Enter VR
          </button>
        </div>
      </div>

      {xrNote && (
        <div className="absolute bottom-4 left-4 right-4 z-10 rounded-lg border border-amber-400/30 bg-slate-950/90 px-3 py-2 text-xs text-amber-200">
          {xrNote}
        </div>
      )}

      <Canvas camera={{ position: [0.35, 1.35, 2.35], fov: 42 }}>
        <XR store={xrStore}>
          <XRDomOverlay style={{ pointerEvents: "none" }}>
            <div className="p-3 text-xs text-sky-200">AirPatient XR Active</div>
          </XRDomOverlay>

          <ambientLight intensity={0.75} />
          <directionalLight position={[3, 5, 4]} intensity={1.3} />
          <pointLight position={[-2, 2, 2]} intensity={0.5} color="#38bdf8" />

          {/* Clinic Floor */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.35, 0]}>
            <circleGeometry args={[3.5, 48]} />
            <meshStandardMaterial color="#0b1220" roughness={0.9} />
          </mesh>
          <gridHelper args={[6, 18, "#1e293b", "#0f172a"]} position={[0, -0.34, 0]} />

          <VirtualPatientAvatar
            emotion={emotion}
            posture={posture}
            mouthOpenRef={mouthOpenRef}
            onPinClick={onPinClick}
          />

          <OrbitControls
            target={[0, 0.95, 0]}
            enablePan={false}
            minDistance={1.4}
            maxDistance={4.0}
            maxPolarAngle={Math.PI / 2}
          />
        </XR>
      </Canvas>
    </div>
  );
}
