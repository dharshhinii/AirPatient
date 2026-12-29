"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  FlaskConical,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Send,
  Stethoscope,
  Volume2,
} from "lucide-react";

import { apiFetch, getAccessToken, getWsBaseUrl } from "@/lib/api";
import { playAuscultationClip, speakPatientReply } from "@/lib/audio";

const PatientScene = dynamic(() => import("@/components/xr/PatientScene"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[420px] items-center justify-center rounded-2xl border border-[var(--ab-border)] bg-slate-950 text-sm text-slate-400">
      Initializing 3D / WebXR Consultation Room...
    </div>
  ),
});

interface TranscriptTurn {
  id?: number;
  turn_index: number;
  speaker: "student" | "patient";
  content: string;
  emotion_tag?: string;
  posture_tag?: string;
}

interface ManifestItem {
  key: string;
  label: string;
  cost_tier?: string;
}

interface WorkspacePayload {
  session: { id: string; status: string; mode: "web3d" | "ar" | "vr" };
  case: {
    id: string;
    title: string;
    patient_display_name: string;
    patient_age: number;
    patient_gender: string;
    chief_complaint: string;
  };
  available_exams: ManifestItem[];
  available_investigations: ManifestItem[];
  transcripts: TranscriptTurn[];
  revealed_exams: Record<string, Record<string, unknown>>;
  revealed_investigations: Record<string, { key: string; label: string; result: string }>;
}

export default function SimulateWorkspacePage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const router = useRouter();

  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [tab, setTab] = useState<"consult" | "examine" | "labs" | "submit">("consult");
  const [transcripts, setTranscripts] = useState<TranscriptTurn[]>([]);
  const [revealedExams, setRevealedExams] = useState<Record<string, Record<string, unknown>>>({});
  const [revealedLabs, setRevealedLabs] = useState<
    Record<string, { key: string; label: string; result: string }>
  >({});

  const [emotion, setEmotion] = useState("anxious");
  const [posture, setPosture] = useState("guarding_abdomen");
  const [mode, setMode] = useState<"web3d" | "ar" | "vr">("web3d");
  const mouthOpenRef = useRef(0);

  const [inputText, setInputText] = useState("");
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [wsStatus, setWsStatus] = useState("connecting");

  const [diagnosis, setDiagnosis] = useState("");
  const [differential, setDifferential] = useState("");
  const [management, setManagement] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const wsRef = useRef<WebSocket | null>(null);
  const stopAudioRef = useRef<(() => void) | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [transcripts]);

  useEffect(() => {
    const loadWorkspace = async () => {
      try {
        const data = await apiFetch<WorkspacePayload>(`/api/v1/sessions/${sessionId}`);
        if (data.session.status === "graded") {
          router.replace(`/simulate/${sessionId}/report`);
          return;
        }
        setWorkspace(data);
        setTranscripts(data.transcripts);
        setRevealedExams(data.revealed_exams);
        setRevealedLabs(data.revealed_investigations);
        setMode(data.session.mode);
        const lastPatient = [...data.transcripts].reverse().find((t) => t.speaker === "patient");
        if (lastPatient?.emotion_tag) setEmotion(lastPatient.emotion_tag);
        if (lastPatient?.posture_tag) setPosture(lastPatient.posture_tag);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed loading consultation");
      }
    };
    void loadWorkspace();
  }, [sessionId, router]);

  useEffect(() => {
    let active = true;
    const connectWs = async () => {
      try {
        const token = await getAccessToken();
        if (!active) return;
        const ws = new WebSocket(`${getWsBaseUrl()}/ws/sessions/${sessionId}`);
        wsRef.current = ws;

        ws.onopen = () => {
          ws.send(JSON.stringify({ type: "auth", token }));
        };
        ws.onmessage = (event) => {
          const msg = JSON.parse(event.data as string);
          if (msg.type === "ready") {
            setWsStatus(msg.mode ?? "connected");
          } else if (msg.type === "expression" && msg.emotion) {
            setEmotion(msg.emotion);
          } else if (msg.type === "posture" && msg.state) {
            setPosture(msg.state);
          } else if (msg.type === "turn_result") {
            setTranscripts((prev) => [...prev, msg.student_turn, msg.patient_turn]);
            if (msg.emotion) setEmotion(msg.emotion);
            if (msg.posture) setPosture(msg.posture);
            setSending(false);
            stopAudioRef.current?.();
            stopAudioRef.current = speakPatientReply(msg.patient_turn.content, (lvl) => {
              mouthOpenRef.current = lvl;
            });
          }
        };
        ws.onclose = () => {
          if (active) setWsStatus("rest-fallback");
        };
      } catch {
        setWsStatus("rest-fallback");
      }
    };
    void connectWs();

    return () => {
      active = false;
      wsRef.current?.close();
      stopAudioRef.current?.();
    };
  }, [sessionId]);

  const sendMessage = async (text: string, channel: "text" | "voice" = "text") => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setInputText("");
    setError("");

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "text_turn", content: trimmed, channel }));
      return;
    }

    try {
      const res = await apiFetch<{
        student_turn: TranscriptTurn;
        patient_turn: TranscriptTurn;
        emotion: string;
        posture: string;
      }>(`/api/v1/sessions/${sessionId}/chat`, {
        method: "POST",
        body: JSON.stringify({ message: trimmed, input_channel: channel }),
      });
      setTranscripts((prev) => [...prev, res.student_turn, res.patient_turn]);
      setEmotion(res.emotion);
      setPosture(res.posture);
      stopAudioRef.current?.();
      stopAudioRef.current = speakPatientReply(res.patient_turn.content, (lvl) => {
        mouthOpenRef.current = lvl;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed sending message");
    } finally {
      setSending(false);
    }
  };

  const toggleVoiceMic = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setError("Browser SpeechRecognition unavailable—type your question below.");
      return;
    }

    if (listening) {
      setListening(false);
      return;
    }

    const recognition = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
    };
    recognition.lang = "en-IN";
    recognition.interimResults = false;
    setListening(true);

    recognition.onresult = (event) => {
      const spoken = event.results[0]?.[0]?.transcript ?? "";
      setListening(false);
      if (spoken.trim()) {
        void sendMessage(spoken, "voice");
      }
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
  };

  const handleExam = async (itemKey: string) => {
    setError("");
    try {
      const finding = await apiFetch<Record<string, unknown>>(
        `/api/v1/sessions/${sessionId}/exam`,
        { method: "POST", body: JSON.stringify({ item_key: itemKey }) }
      );
      setRevealedExams((prev) => ({ ...prev, [itemKey]: finding }));
      setTab("examine");
      if (typeof finding.audio_type === "string") {
        playAuscultationClip(finding.audio_type);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed running exam");
    }
  };

  const handleOrderLab = async (itemKey: string) => {
    setError("");
    try {
      const res = await apiFetch<{ key: string; label: string; result: string }>(
        `/api/v1/sessions/${sessionId}/investigation`,
        { method: "POST", body: JSON.stringify({ item_key: itemKey }) }
      );
      setRevealedLabs((prev) => ({ ...prev, [itemKey]: res }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed ordering investigation");
    }
  };

  const handleSubmitDiagnosis = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      await apiFetch(`/api/v1/sessions/${sessionId}/submit`, {
        method: "POST",
        body: JSON.stringify({
          submitted_diagnosis: diagnosis,
          submitted_differential: differential,
          submitted_management: management,
        }),
      });
      router.push(`/simulate/${sessionId}/report`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed submitting consultation");
      setSubmitting(false);
    }
  };

  if (!workspace) {
    return (
      <main className="ab-grid-bg flex min-h-screen items-center justify-center px-6">
        <div className="ab-glass rounded-2xl p-8 text-sm text-slate-300">
          {error || "Loading consultation workspace..."}
        </div>
      </main>
    );
  }

  return (
    <main className="ab-grid-bg flex min-h-screen flex-col px-4 py-4 lg:px-6">
      {/* Top Bar */}
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--ab-border)] bg-[var(--ab-surface)]/90 px-4 py-3 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <Link
            href="/student"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--ab-border)] px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Cases
          </Link>
          <div>
            <h1 className="font-[family-name:var(--font-space-grotesk)] text-sm font-semibold text-white sm:text-base">
              {workspace.case.title}
            </h1>
            <p className="text-xs text-[var(--ab-text-muted)]">
              {workspace.case.patient_display_name} • {workspace.case.patient_age}y{" "}
              {workspace.case.patient_gender} • Channel: {wsStatus}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setTab("submit")}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-400 to-indigo-500 px-4 py-2 text-xs font-semibold text-slate-950"
        >
          <Lock className="h-3.5 w-3.5" />
          Submit Diagnosis
        </button>
      </header>

      {error && (
        <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid flex-1 gap-4 lg:grid-cols-12">
        {/* Left: Interactive 3D / AR / VR Patient */}
        <div className="lg:col-span-7">
          <PatientScene
            patientName={workspace.case.patient_display_name}
            emotion={emotion}
            posture={posture}
            mouthOpenRef={mouthOpenRef}
            onPinClick={(examKey) => void handleExam(examKey)}
            activeMode={mode}
            onModeChange={setMode}
          />
        </div>

        {/* Right: Clinical Controls & Transcript */}
        <div className="ab-glass flex h-[560px] flex-col rounded-2xl lg:col-span-5 lg:h-[calc(100vh-120px)]">
          {/* Tabs */}
          <div className="grid grid-cols-4 border-b border-[var(--ab-border)] p-1.5 text-xs font-medium">
            {[
              { id: "consult", label: "Consult", icon: MessageSquare },
              { id: "examine", label: "Examine", icon: Stethoscope },
              { id: "labs", label: "Labs", icon: FlaskConical },
              { id: "submit", label: "Submit", icon: CheckCircle2 },
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id as typeof tab)}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2 transition ${
                  tab === id
                    ? "bg-sky-400/15 text-sky-300 border border-sky-400/30"
                    : "text-[var(--ab-text-muted)] hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          {/* Tab Content */}
          <div className="flex-1 overflow-y-auto p-4">
            {tab === "consult" && (
              <div className="space-y-3">
                {transcripts.map((t, idx) => (
                  <div
                    key={`${t.turn_index}-${idx}`}
                    className={`flex flex-col ${
                      t.speaker === "student" ? "items-end" : "items-start"
                    }`}
                  >
                    <span className="mb-1 text-[10px] uppercase tracking-wider text-slate-400">
                      {t.speaker === "student" ? "You (Doctor)" : workspace.case.patient_display_name}
                    </span>
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                        t.speaker === "student"
                          ? "bg-sky-500/20 border border-sky-400/30 text-sky-50"
                          : "bg-slate-900/90 border border-white/10 text-slate-200"
                      }`}
                    >
                      {t.content}
                    </div>
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>
            )}

            {tab === "examine" && (
              <div className="space-y-4">
                <p className="text-xs text-[var(--ab-text-muted)]">
                  Click any examination button (or tap the 3D anatomical pins on the patient) to
                  record and inspect deterministic findings.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {workspace.available_exams.map((ex) => (
                    <button
                      key={ex.key}
                      type="button"
                      onClick={() => void handleExam(ex.key)}
                      className="flex items-center justify-between rounded-xl border border-[var(--ab-border)] bg-slate-950/60 px-3 py-2 text-left text-xs font-medium text-slate-200 transition hover:border-sky-400/50"
                    >
                      <span>{ex.label}</span>
                      {(ex.key === "heart_sounds" || ex.key === "lung_sounds") && (
                        <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                      )}
                    </button>
                  ))}
                </div>

                <div className="space-y-2.5 pt-2">
                  {Object.entries(revealedExams).map(([k, val]) => (
                    <div
                      key={k}
                      className="rounded-xl border border-emerald-500/25 bg-emerald-950/20 p-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-emerald-300">
                          {String(val.label ?? k)}
                        </span>
                        {typeof val.audio_type === "string" && (
                          <button
                            type="button"
                            onClick={() => playAuscultationClip(String(val.audio_type))}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 px-2 py-0.5 text-[11px] text-emerald-200 hover:bg-emerald-500/30"
                          >
                            <Volume2 className="h-3 w-3" /> Replay Audio
                          </button>
                        )}
                      </div>
                      {k === "vitals" ? (
                        <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs text-slate-200">
                          <div>HR: {String(val.hr)}</div>
                          <div>BP: {String(val.bp)}</div>
                          <div>Temp: {String(val.temp)}</div>
                          <div>RR: {String(val.rr)}</div>
                          <div>SpO2: {String(val.spo2)}</div>
                        </div>
                      ) : (
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
                          {String(val.text ?? "")}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === "labs" && (
              <div className="space-y-4">
                <p className="text-xs text-[var(--ab-text-muted)]">
                  Order relevant diagnostic investigations. Unnecessary or high-cost tests are
                  logged and penalized in the rubric.
                </p>
                <div className="grid gap-2">
                  {workspace.available_investigations.map((lab) => {
                    const ordered = Boolean(revealedLabs[lab.key]);
                    return (
                      <div
                        key={lab.key}
                        className="rounded-xl border border-[var(--ab-border)] bg-slate-950/60 p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-white">{lab.label}</p>
                            <p className="text-[10px] uppercase text-slate-400">
                              Cost Tier: {lab.cost_tier ?? "medium"}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleOrderLab(lab.key)}
                            className={`rounded-lg px-3 py-1 text-xs font-medium ${
                              ordered
                                ? "border border-sky-400/30 bg-sky-400/10 text-sky-300"
                                : "bg-sky-400 text-slate-950 hover:brightness-110"
                            }`}
                          >
                            {ordered ? "Ordered" : "Order Test"}
                          </button>
                        </div>
                        {ordered && (
                          <p className="mt-2 rounded-lg border border-white/10 bg-slate-900 p-2 text-xs text-emerald-200">
                            {revealedLabs[lab.key].result}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {tab === "submit" && (
              <form onSubmit={(e) => void handleSubmitDiagnosis(e)} className="space-y-4">
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-200">
                  Submitting permanently locks this consultation and triggers the 6-criterion Hybrid
                  AI + Deterministic Grader.
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Primary Diagnosis *
                  </label>
                  <input
                    required
                    value={diagnosis}
                    onChange={(e) => setDiagnosis(e.target.value)}
                    placeholder="e.g., Acute Appendicitis"
                    className="w-full rounded-xl border border-[var(--ab-border)] bg-slate-950/70 px-3 py-2 text-sm text-white outline-none focus:border-sky-400"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Differential Diagnoses
                  </label>
                  <input
                    value={differential}
                    onChange={(e) => setDifferential(e.target.value)}
                    placeholder="e.g., Mesenteric lymphadenitis, Right ureteric colic"
                    className="w-full rounded-xl border border-[var(--ab-border)] bg-slate-950/70 px-3 py-2 text-sm text-white outline-none focus:border-sky-400"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Proposed Management Plan *
                  </label>
                  <textarea
                    required
                    rows={4}
                    value={management}
                    onChange={(e) => setManagement(e.target.value)}
                    placeholder="e.g., Keep NPO, IV isotonic fluids, analgesia, urgent surgical consult for appendectomy"
                    className="w-full rounded-xl border border-[var(--ab-border)] bg-slate-950/70 px-3 py-2 text-sm text-white outline-none focus:border-sky-400"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-400 to-indigo-500 py-2.5 text-sm font-semibold text-slate-950 disabled:opacity-50"
                >
                  <Activity className="h-4 w-4" />
                  {submitting ? "Grading Consultation..." : "Lock & Grade Assessment"}
                </button>
              </form>
            )}
          </div>

          {/* Chat Input Footer (only on consult tab) */}
          {tab === "consult" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage(inputText, "text");
              }}
              className="flex items-center gap-2 border-t border-[var(--ab-border)] p-3"
            >
              <button
                type="button"
                onClick={toggleVoiceMic}
                title="Speak to virtual patient"
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition ${
                  listening
                    ? "border-rose-400 bg-rose-500/20 text-rose-300 animate-pulse"
                    : "border-[var(--ab-border)] bg-slate-950/70 text-sky-300 hover:border-sky-400"
                }`}
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              <input
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Ask about pain onset, migration, nausea, fever..."
                className="flex-1 rounded-xl border border-[var(--ab-border)] bg-slate-950/70 px-3 py-2 text-sm text-white outline-none focus:border-sky-400"
              />
              <button
                type="submit"
                disabled={sending || !inputText.trim()}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-400 text-slate-950 transition hover:brightness-110 disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
