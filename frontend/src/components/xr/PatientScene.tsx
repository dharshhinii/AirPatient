"use client";

import { useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Html, OrbitControls, RoundedBox } from "@react-three/drei";
import { XR, XRDomOverlay, createXRStore } from "@react-three/xr";
import * as THREE from "three";

const xrStore = createXRStore();

interface PatientAppearance {
  skin: string;
  hair: string;
  gown: string;
  pants: string;
}

function getPatientAppearance(patientName: string): PatientAppearance {
  const n = patientName.toLowerCase();
  if (n.includes("meera")) {
    return { skin: "#c68660", hair: "#18181b", gown: "#2d4a5e", pants: "#1f2937" };
  }
  if (n.includes("lakshmi")) {
    return { skin: "#b87a56", hair: "#3f3f46", gown: "#3b4252", pants: "#1e293b" };
  }
  if (n.includes("suresh")) {
    return { skin: "#b67852", hair: "#52525b", gown: "#254457", pants: "#1f2937" };
  }
  if (n.includes("raghav")) {
    return { skin: "#cf906c", hair: "#18181b", gown: "#1e3a4c", pants: "#18181b" };
  }
  return { skin: "#cc8d68", hair: "#18181b", gown: "#1e3f52", pants: "#1e293b" };
}

interface PatientSceneProps {
  patientName: string;
  emotion: string;
  posture: string;
  mouthOpenRef: React.MutableRefObject<number>;
  onPinClick: (examKey: string) => void;
  activeMode: "web3d" | "ar" | "vr";
  onModeChange: (mode: "web3d" | "ar" | "vr") => void;
  vitalsSnapshot?: Record<string, unknown> | null;
  availableExams?: Array<{ key: string; label: string }>;
}

function ClinicEnvironment({ vitalsChecked }: { vitalsChecked: boolean }) {
  return (
    <group>
      {/* Clinical Tile Floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.35, 0]} receiveShadow>
        <planeGeometry args={[12, 12]} />
        <meshStandardMaterial color="#10161f" roughness={0.85} metalness={0.05} />
      </mesh>

      {/* Exam Room Back Wall */}
      <mesh position={[0, 1.5, -1.6]} receiveShadow>
        <planeGeometry args={[10, 4.2]} />
        <meshStandardMaterial color="#161f2c" roughness={0.92} />
      </mesh>

      {/* Subtle Clinical Accent Wall Strip */}
      <mesh position={[0, 0.85, -1.59]}>
        <planeGeometry args={[10, 0.08]} />
        <meshStandardMaterial color="#14b8a6" emissive="#0d9488" emissiveIntensity={0.25} />
      </mesh>

      {/* Wheeled Vital Signs Monitor Stand beside Patient */}
      <group position={[-0.95, -0.35, -0.35]} rotation={[0, 0.35, 0]}>
        <mesh position={[0, 0.03, 0]}>
          <cylinderGeometry args={[0.24, 0.26, 0.04, 24]} />
          <meshStandardMaterial color="#334155" metalness={0.7} roughness={0.3} />
        </mesh>
        <mesh position={[0, 0.65, 0]}>
          <cylinderGeometry args={[0.025, 0.028, 1.25, 16]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.8} roughness={0.25} />
        </mesh>
        {/* Monitor Screen Bezel */}
        <RoundedBox args={[0.42, 0.3, 0.08]} radius={0.02} position={[0, 1.32, 0]}>
          <meshStandardMaterial color="#1e293b" roughness={0.4} metalness={0.3} />
        </RoundedBox>
        {/* Monitor Display Panel */}
        <mesh position={[0, 1.32, 0.043]}>
          <planeGeometry args={[0.36, 0.24]} />
          <meshStandardMaterial
            color="#041512"
            emissive={vitalsChecked ? "#10b981" : "#0f766e"}
            emissiveIntensity={vitalsChecked ? 0.55 : 0.18}
          />
        </mesh>
      </group>
    </group>
  );
}

function VirtualPatientAvatar({
  patientName,
  emotion,
  posture,
  mouthOpenRef,
  onPinClick,
  availableExams,
}: {
  patientName: string;
  emotion: string;
  posture: string;
  mouthOpenRef: React.MutableRefObject<number>;
  onPinClick: (examKey: string) => void;
  availableExams: Array<{ key: string; label: string }>;
}) {
  const appearance = useMemo(() => getPatientAppearance(patientName), [patientName]);
  const rootRef = useRef<THREE.Group>(null);
  const chestRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const upperLipRef = useRef<THREE.Mesh>(null);
  const lowerLipRef = useRef<THREE.Mesh>(null);
  const mouthCavityRef = useRef<THREE.Mesh>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const leftBrowRef = useRef<THREE.Mesh>(null);
  const rightBrowRef = useRef<THREE.Mesh>(null);
  const leftLidRef = useRef<THREE.Mesh>(null);
  const rightLidRef = useRef<THREE.Mesh>(null);

  const primaryBodyExam = useMemo(() => {
    const keys = new Set(availableExams.map((e) => e.key));
    if (keys.has("abdomen_palpation")) return { key: "abdomen_palpation", label: "Palpate RLQ" };
    if (keys.has("skin_rash_exam")) return { key: "skin_rash_exam", label: "Check Rash" };
    if (keys.has("monofilament_foot_exam"))
      return { key: "monofilament_foot_exam", label: "Foot Exam" };
    if (keys.has("neck_stiffness")) return { key: "neck_stiffness", label: "Neck Exam" };
    return { key: availableExams[1]?.key ?? "vitals", label: availableExams[1]?.label ?? "Examine" };
  }, [availableExams]);

  const chestExam = useMemo(() => {
    const keys = new Set(availableExams.map((e) => e.key));
    if (keys.has("lung_sounds") && posture === "labored_breathing") {
      return { key: "lung_sounds", label: "Lung Sounds" };
    }
    if (keys.has("heart_sounds")) return { key: "heart_sounds", label: "Heart Sounds" };
    if (keys.has("cranial_nerves")) return { key: "cranial_nerves", label: "Neuro Exam" };
    return { key: "vitals", label: "Check Vitals" };
  }, [availableExams, posture]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    const isGuarding = posture === "guarding_abdomen";
    const isShivering = posture === "shivering";
    const isLabored = posture === "labored_breathing";
    const isDistressed =
      emotion === "wince" ||
      emotion === "distressed" ||
      emotion === "anxious" ||
      emotion === "squinting";

    // Subtle breathing + clinical posture
    if (chestRef.current) {
      const breathRate = isLabored ? 4.4 : 1.65;
      const breathAmp = isLabored ? 0.024 : 0.011;
      chestRef.current.position.y = 1.14 + Math.sin(t * breathRate) * breathAmp;
      const targetLean = isGuarding ? 0.16 : isLabored ? 0.2 : 0.02;
      chestRef.current.rotation.x = THREE.MathUtils.lerp(
        chestRef.current.rotation.x,
        targetLean,
        0.08
      );
      chestRef.current.rotation.z = isShivering ? Math.sin(t * 28) * 0.012 : 0;
    }

    // Head subtle gaze + natural tilt
    if (headRef.current) {
      headRef.current.rotation.y = Math.sin(t * 0.55) * 0.05;
      headRef.current.rotation.z = THREE.MathUtils.lerp(
        headRef.current.rotation.z,
        isDistressed ? -0.08 : 0,
        0.08
      );
    }

    // Natural eye blinking every ~4 seconds
    const blinkCycle = t % 4.2;
    const blinkScale = blinkCycle > 4.02 ? 1.0 : emotion === "squinting" ? 0.45 : 0.08;
    if (leftLidRef.current && rightLidRef.current) {
      leftLidRef.current.scale.y = blinkScale;
      rightLidRef.current.scale.y = blinkScale;
    }

    // Realistic Lip-Sync (Upper + Lower lip parting + mouth cavity)
    const open = THREE.MathUtils.clamp(mouthOpenRef.current, 0, 1);
    if (lowerLipRef.current && upperLipRef.current && mouthCavityRef.current) {
      lowerLipRef.current.position.y = THREE.MathUtils.lerp(
        lowerLipRef.current.position.y,
        -0.068 - open * 0.022,
        0.4
      );
      upperLipRef.current.position.y = THREE.MathUtils.lerp(
        upperLipRef.current.position.y,
        -0.057 + open * 0.006,
        0.4
      );
      mouthCavityRef.current.scale.y = THREE.MathUtils.lerp(
        mouthCavityRef.current.scale.y,
        0.15 + open * 1.4,
        0.4
      );
    }

    // Right arm moves over RLQ for guarding_abdomen, or rests on knee
    if (rightArmRef.current) {
      rightArmRef.current.rotation.z = THREE.MathUtils.lerp(
        rightArmRef.current.rotation.z,
        isGuarding ? -0.72 : -0.14,
        0.08
      );
      rightArmRef.current.rotation.x = THREE.MathUtils.lerp(
        rightArmRef.current.rotation.x,
        isGuarding ? -0.78 : -0.35,
        0.08
      );
    }
    if (leftArmRef.current) {
      leftArmRef.current.rotation.x = THREE.MathUtils.lerp(
        leftArmRef.current.rotation.x,
        isLabored ? -0.45 : -0.32,
        0.08
      );
    }

    // Brow expression
    const browTilt = isDistressed ? 0.2 : 0.0;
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

  return (
    <group ref={rootRef} position={[0, -0.35, 0]}>
      {/* Stainless Examination Couch / Stool */}
      <RoundedBox args={[0.96, 0.11, 0.68]} radius={0.04} position={[0, 0.45, -0.05]}>
        <meshStandardMaterial color="#1e293b" roughness={0.65} />
      </RoundedBox>
      <mesh position={[-0.36, 0.22, -0.28]}>
        <cylinderGeometry args={[0.025, 0.025, 0.44, 16]} />
        <meshStandardMaterial color="#64748b" metalness={0.75} roughness={0.25} />
      </mesh>
      <mesh position={[0.36, 0.22, -0.28]}>
        <cylinderGeometry args={[0.025, 0.025, 0.44, 16]} />
        <meshStandardMaterial color="#64748b" metalness={0.75} roughness={0.25} />
      </mesh>
      <mesh position={[-0.36, 0.22, 0.18]}>
        <cylinderGeometry args={[0.025, 0.025, 0.44, 16]} />
        <meshStandardMaterial color="#64748b" metalness={0.75} roughness={0.25} />
      </mesh>
      <mesh position={[0.36, 0.22, 0.18]}>
        <cylinderGeometry args={[0.025, 0.025, 0.44, 16]} />
        <meshStandardMaterial color="#64748b" metalness={0.75} roughness={0.25} />
      </mesh>

      {/* Pelvis & Seated Legs (Capsule anatomy) */}
      <RoundedBox args={[0.4, 0.18, 0.28]} radius={0.07} position={[0, 0.59, 0]}>
        <meshStandardMaterial color={appearance.pants} roughness={0.85} />
      </RoundedBox>
      {/* Thighs */}
      <mesh position={[-0.12, 0.56, 0.22]} rotation={[Math.PI / 2, 0, 0]}>
        <capsuleGeometry args={[0.078, 0.28, 8, 16]} />
        <meshStandardMaterial color={appearance.pants} roughness={0.85} />
      </mesh>
      <mesh position={[0.12, 0.56, 0.22]} rotation={[Math.PI / 2, 0, 0]}>
        <capsuleGeometry args={[0.078, 0.28, 8, 16]} />
        <meshStandardMaterial color={appearance.pants} roughness={0.85} />
      </mesh>
      {/* Lower Legs */}
      <mesh position={[-0.12, 0.28, 0.38]}>
        <capsuleGeometry args={[0.062, 0.34, 8, 16]} />
        <meshStandardMaterial color={appearance.pants} roughness={0.85} />
      </mesh>
      <mesh position={[0.12, 0.28, 0.38]}>
        <capsuleGeometry args={[0.062, 0.34, 8, 16]} />
        <meshStandardMaterial color={appearance.pants} roughness={0.85} />
      </mesh>

      {/* Articulated Torso + Head */}
      <group ref={chestRef} position={[0, 1.14, 0]}>
        {/* Sculpted Gown Torso */}
        <RoundedBox args={[0.44, 0.54, 0.26]} radius={0.09} position={[0, -0.18, 0]}>
          <meshStandardMaterial color={appearance.gown} roughness={0.78} />
        </RoundedBox>
        {/* Collar V-neck detail */}
        <mesh position={[0, 0.08, 0.11]} rotation={[0.25, 0, 0]}>
          <torusGeometry args={[0.085, 0.015, 10, 24]} />
          <meshStandardMaterial color={appearance.skin} roughness={0.6} />
        </mesh>

        {/* Neck */}
        <mesh position={[0, 0.16, 0]}>
          <cylinderGeometry args={[0.062, 0.072, 0.14, 24]} />
          <meshStandardMaterial color={appearance.skin} roughness={0.58} />
        </mesh>

        {/* Sculpted Cranium & Face */}
        <group ref={headRef} position={[0, 0.33, 0.01]}>
          <mesh scale={[0.88, 1.06, 0.94]}>
            <sphereGeometry args={[0.165, 36, 36]} />
            <meshStandardMaterial color={appearance.skin} roughness={0.52} />
          </mesh>
          {/* Ears */}
          <mesh position={[-0.145, -0.01, -0.01]} scale={[0.45, 0.85, 0.6]}>
            <sphereGeometry args={[0.032, 16, 16]} />
            <meshStandardMaterial color={appearance.skin} roughness={0.58} />
          </mesh>
          <mesh position={[0.145, -0.01, -0.01]} scale={[0.45, 0.85, 0.6]}>
            <sphereGeometry args={[0.032, 16, 16]} />
            <meshStandardMaterial color={appearance.skin} roughness={0.58} />
          </mesh>
          {/* Hair Cap */}
          <mesh position={[0, 0.042, -0.02]} scale={[0.91, 1.04, 0.96]}>
            <sphereGeometry args={[0.168, 28, 28, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
            <meshStandardMaterial color={appearance.hair} roughness={0.85} />
          </mesh>

          {/* Eyes (Sclera + Iris + Blinking Lid) */}
          <group position={[-0.048, 0.02, 0.136]}>
            <mesh>
              <sphereGeometry args={[0.019, 16, 16]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.2} />
            </mesh>
            <mesh position={[0, 0, 0.012]}>
              <sphereGeometry args={[0.01, 16, 16]} />
              <meshStandardMaterial color="#18181b" roughness={0.15} />
            </mesh>
            <mesh ref={leftLidRef} position={[0, 0.008, 0.013]}>
              <boxGeometry args={[0.038, 0.026, 0.016]} />
              <meshStandardMaterial color={appearance.skin} roughness={0.55} />
            </mesh>
          </group>

          <group position={[0.048, 0.02, 0.136]}>
            <mesh>
              <sphereGeometry args={[0.019, 16, 16]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.2} />
            </mesh>
            <mesh position={[0, 0, 0.012]}>
              <sphereGeometry args={[0.01, 16, 16]} />
              <meshStandardMaterial color="#18181b" roughness={0.15} />
            </mesh>
            <mesh ref={rightLidRef} position={[0, 0.008, 0.013]}>
              <boxGeometry args={[0.038, 0.026, 0.016]} />
              <meshStandardMaterial color={appearance.skin} roughness={0.55} />
            </mesh>
          </group>

          {/* Eyebrows */}
          <mesh ref={leftBrowRef} position={[-0.048, 0.052, 0.142]}>
            <boxGeometry args={[0.042, 0.008, 0.01]} />
            <meshStandardMaterial color={appearance.hair} />
          </mesh>
          <mesh ref={rightBrowRef} position={[0.048, 0.052, 0.142]}>
            <boxGeometry args={[0.042, 0.008, 0.01]} />
            <meshStandardMaterial color={appearance.hair} />
          </mesh>

          {/* Nose Bridge */}
          <mesh position={[0, -0.008, 0.152]} rotation={[0.15, 0, 0]}>
            <capsuleGeometry args={[0.011, 0.032, 6, 12]} />
            <meshStandardMaterial color={appearance.skin} roughness={0.52} />
          </mesh>

          {/* Sculpted Viseme Lips + Mouth */}
          <mesh ref={upperLipRef} position={[0, -0.057, 0.143]}>
            <capsuleGeometry args={[0.006, 0.034, 6, 12]} />
            <meshStandardMaterial color="#9f5b52" roughness={0.55} />
          </mesh>
          <mesh ref={mouthCavityRef} position={[0, -0.063, 0.138]} scale={[1, 0.15, 1]}>
            <boxGeometry args={[0.044, 0.022, 0.014]} />
            <meshStandardMaterial color="#3b0d0c" roughness={0.8} />
          </mesh>
          <mesh ref={lowerLipRef} position={[0, -0.068, 0.141]}>
            <capsuleGeometry args={[0.0065, 0.032, 6, 12]} />
            <meshStandardMaterial color="#96544b" roughness={0.55} />
          </mesh>

          {/* Vitals Pin */}
          <Html position={[0.23, 0.1, 0]} center distanceFactor={2.6}>
            <button
              type="button"
              onClick={() => onPinClick("vitals")}
              className="whitespace-nowrap rounded-md border border-teal-400/50 bg-[#090c10]/90 px-2.5 py-1 text-[11px] font-medium text-teal-300 shadow-lg backdrop-blur transition hover:bg-[#14b8a6] hover:text-slate-950"
            >
              Vitals
            </button>
          </Html>
        </group>

        {/* Left Arm (Capsule) */}
        <group ref={leftArmRef} position={[-0.27, 0.03, 0]} rotation={[-0.32, 0, 0.12]}>
          <mesh position={[0, -0.17, 0.04]}>
            <capsuleGeometry args={[0.052, 0.28, 8, 16]} />
            <meshStandardMaterial color={appearance.gown} roughness={0.78} />
          </mesh>
          <mesh position={[0, -0.36, 0.11]} rotation={[-0.5, 0, 0]}>
            <capsuleGeometry args={[0.042, 0.2, 8, 16]} />
            <meshStandardMaterial color={appearance.skin} roughness={0.58} />
          </mesh>
        </group>

        {/* Right Arm (Animates smoothly to RLQ for guarding_abdomen) */}
        <group ref={rightArmRef} position={[0.27, 0.03, 0]}>
          <mesh position={[0, -0.17, 0.04]}>
            <capsuleGeometry args={[0.052, 0.28, 8, 16]} />
            <meshStandardMaterial color={appearance.gown} roughness={0.78} />
          </mesh>
          <mesh position={[-0.04, -0.35, 0.14]} rotation={[-0.55, 0, 0.35]}>
            <capsuleGeometry args={[0.042, 0.2, 8, 16]} />
            <meshStandardMaterial color={appearance.skin} roughness={0.58} />
          </mesh>
        </group>

        {/* Chest Auscultation / Neuro Pin */}
        <Html position={[-0.14, -0.04, 0.17]} center distanceFactor={2.6}>
          <button
            type="button"
            onClick={() => onPinClick(chestExam.key)}
            className="whitespace-nowrap rounded-md border border-emerald-400/50 bg-[#090c10]/90 px-2.5 py-1 text-[11px] font-medium text-emerald-300 shadow-lg backdrop-blur transition hover:bg-emerald-400 hover:text-slate-950"
          >
            {chestExam.label}
          </button>
        </Html>

        {/* Primary Targeted Body Exam Pin */}
        <Html position={[0.13, -0.32, 0.17]} center distanceFactor={2.6}>
          <button
            type="button"
            onClick={() => onPinClick(primaryBodyExam.key)}
            className="whitespace-nowrap rounded-md border border-amber-400/50 bg-[#090c10]/90 px-2.5 py-1 text-[11px] font-medium text-amber-300 shadow-lg backdrop-blur transition hover:bg-amber-400 hover:text-slate-950"
          >
            {primaryBodyExam.label}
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
  vitalsSnapshot,
  availableExams = [],
}: PatientSceneProps) {
  const [xrNote, setXrNote] = useState("");

  const handleEnterXR = async (mode: "ar" | "vr") => {
    setXrNote("");
    try {
      const session = mode === "ar" ? await xrStore.enterAR() : await xrStore.enterVR();
      if (!session) {
        setXrNote(
          mode === "ar"
            ? "WebXR AR requires ARCore Chrome on Android. Running interactive 3D exam room."
            : "No WebXR VR headset connected. Running interactive 3D exam room."
        );
      } else {
        onModeChange(mode);
      }
    } catch {
      setXrNote("WebXR unavailable in this browser; using interactive 3D exam room.");
    }
  };

  return (
    <div className="relative h-full min-h-[440px] w-full overflow-hidden rounded-xl border border-[var(--ab-border)] bg-[#0b1017]">
      {/* Top Clinical Status Bar */}
      <div className="pointer-events-none absolute left-4 right-4 top-4 z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-white/10 bg-[#090c10]/85 px-3 py-1.5 backdrop-blur-md">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          <span className="text-xs font-semibold text-white">{patientName}</span>
          <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] font-medium capitalize text-slate-200">
            {emotion.replace(/_/g, " ")}
          </span>
          <span className="rounded bg-teal-500/15 px-2 py-0.5 text-[10px] font-medium capitalize text-teal-300">
            {posture.replace(/_/g, " ")}
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleEnterXR("ar")}
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              activeMode === "ar"
                ? "border-teal-400 bg-[#14b8a6] text-slate-950"
                : "border-white/15 bg-[#090c10]/85 text-slate-200 hover:border-teal-400/50"
            }`}
          >
            AR View
          </button>
          <button
            type="button"
            onClick={() => void handleEnterXR("vr")}
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              activeMode === "vr"
                ? "border-teal-400 bg-[#14b8a6] text-slate-950"
                : "border-white/15 bg-[#090c10]/85 text-slate-200 hover:border-teal-400/50"
            }`}
          >
            VR Headset
          </button>
        </div>
      </div>

      {/* Live Bedside Vitals Telemetry Strip (appears once Vitals checked) */}
      {vitalsSnapshot && (
        <div className="pointer-events-none absolute bottom-4 left-4 z-10 flex flex-wrap gap-2 rounded-lg border border-emerald-500/30 bg-[#071210]/90 px-3 py-2 text-[11px] font-mono text-emerald-300 backdrop-blur">
          <span>HR {String(vitalsSnapshot.hr ?? "")}</span>
          <span>• BP {String(vitalsSnapshot.bp ?? "")}</span>
          <span>• T {String(vitalsSnapshot.temp ?? "")}</span>
          <span>• SpO2 {String(vitalsSnapshot.spo2 ?? "")}</span>
        </div>
      )}

      {xrNote && (
        <div className="absolute bottom-4 right-4 z-10 max-w-xs rounded-lg border border-amber-500/30 bg-[#090c10]/95 px-3 py-2 text-[11px] text-amber-200">
          {xrNote}
        </div>
      )}

      <Canvas shadows camera={{ position: [0.25, 1.32, 2.35], fov: 40 }}>
        <XR store={xrStore}>
          <XRDomOverlay style={{ pointerEvents: "none" }}>
            <div className="p-3 text-xs text-teal-200">AirPatient XR Active</div>
          </XRDomOverlay>

          <ambientLight intensity={0.65} />
          <directionalLight position={[2.5, 4.5, 3.5]} intensity={1.35} castShadow />
          <directionalLight position={[-3, 2, 1]} intensity={0.45} color="#ccfbf1" />

          <ClinicEnvironment vitalsChecked={Boolean(vitalsSnapshot)} />

          <ContactShadows
            position={[0, -0.348, 0]}
            opacity={0.55}
            scale={5}
            blur={2.2}
            far={2.5}
          />

          <VirtualPatientAvatar
            patientName={patientName}
            emotion={emotion}
            posture={posture}
            mouthOpenRef={mouthOpenRef}
            onPinClick={onPinClick}
            availableExams={availableExams}
          />

          <OrbitControls
            target={[0, 0.92, 0]}
            enablePan={false}
            minDistance={1.4}
            maxDistance={3.8}
            maxPolarAngle={Math.PI / 2}
          />
        </XR>
      </Canvas>
    </div>
  );
}
