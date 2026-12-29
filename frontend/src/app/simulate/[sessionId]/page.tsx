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
    <div className="flex h-full min-h-[440px] items-center justify-center rounded-xl border border-[var(--ab-border)] bg-[#0b1017] text-sm text-slate-400">
      Loading Examination Room...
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

const QUICK_PROMPTS = [
  "When did this start and how has it progressed?",
  "What makes the symptoms worse or better?",
  "Any fever, nausea, or other associated symptoms?",
  "Any past medical history, medications, or red flags?",
];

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
  const [posture, setPosture] = useState("idle_seated");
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
            setWsStatus(msg.mode === "gemini-live-1" ? "Live Audio" : "Connected");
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
          if (active) setWsStatus("REST Active");
        };
      } catch {
        setWsStatus("REST Active");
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
      (
        window as unknown as {
          SpeechRecognition?: new () => unknown;
          webkitSpeechRecognition?: new () => unknown;
        }
      ).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setError("Browser voice input unavailable—type or tap a clinical question below.");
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
        <div className="ab-glass rounded-xl p-8 text-sm text-slate-300">
          {error || "Loading consultation workspace..."}
        </div>
      </main>
    );
  }

  const studentTurnsCount = transcripts.filter((t) => t.speaker === "student").length;
  const examsCount = Object.keys(revealedExams).length;
  const labsCount = Object.keys(revealedLabs).length;

  return (
    <main className="ab-grid-bg flex min-h-screen flex-col px-4 py-4 lg:px-6">
      {/* Clinical Top Bar */}
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface)] px-4 py-3">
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
              {workspace.case.patient_display_name} ({workspace.case.patient_age}y{" "}
              {workspace.case.patient_gender}) • {wsStatus}
            </p>
          </div>
        </div>

        {/* Live OSCE Progress Telemetry */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden items-center gap-3 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-bg)] px-3 py-1.5 text-[11px] text-slate-300 sm:flex">
            <span>History: {studentTurnsCount} Qs</span>
            <span className="text-slate-600">|</span>
            <span>Exams: {examsCount}</span>
            <span className="text-slate-600">|</span>
            <span>Labs: {labsCount}</span>
          </div>

          <button
            type="button"
            onClick={() => setTab("submit")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#14b8a6] px-4 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-[#2dd4bf]"
          >
            <Lock className="h-3.5 w-3.5" />
            Submit Plan
          </button>
        </div>
      </header>

      {error && (
        <div className="mb-3 rounded-lg border border-rose-500/30 bg-rose-950/40 px-4 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid flex-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <PatientScene
            patientName={workspace.case.patient_display_name}
            emotion={emotion}
            posture={posture}
            mouthOpenRef={mouthOpenRef}
            onPinClick={(examKey) => void handleExam(examKey)}
            activeMode={mode}
            onModeChange={setMode}
            vitalsSnapshot={revealedExams.vitals ?? null}
            availableExams={workspace.available_exams}
          />
        </div>

        {/* Right: Clinical Controls & Transcript */}
        <div className="ab-glass flex h-[560px] flex-col rounded-xl lg:col-span-5 lg:h-[calc(100vh-116px)]">
          <div className="grid grid-cols-4 border-b border-[var(--ab-border)] p-1.5 text-xs font-medium">
            {[
              { id: "consult", label: "History", icon: MessageSquare },
              { id: "examine", label: "Examine", icon: Stethoscope },
              { id: "labs", label: "Labs", icon: FlaskConical },
              { id: "submit", label: "Submit", icon: CheckCircle2 },
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id as typeof tab)}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
                  tab === id
                    ? "bg-teal-500/15 text-teal-300 border border-teal-500/30"
                    : "text-[var(--ab-text-muted)] hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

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
                    <span className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">
                      {t.speaker === "student" ? "Doctor" : workspace.case.patient_display_name}
                    </span>
                    <div
                      className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                        t.speaker === "student"
                          ? "bg-teal-500/15 border border-teal-500/30 text-teal-50"
                          : "bg-[var(--ab-bg)] border border-[var(--ab-border)] text-slate-200"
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
                  Select a bedside examination below or click the anatomical markers on the patient.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {workspace.available_exams.map((ex) => (
                    <button
                      key={ex.key}
                      type="button"
                      onClick={() => void handleExam(ex.key)}
                      className="flex items-center justify-between rounded-lg border border-[var(--ab-border)] bg-[var(--ab-bg)] px-3 py-2 text-left text-xs font-medium text-slate-200 transition hover:border-teal-500/50"
                    >
                      <span>{ex.label}</span>
                      {ex.key.includes("sounds") && (
                        <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                      )}
                    </button>
                  ))}
                </div>

                <div className="space-y-2.5 pt-2">
                  {Object.entries(revealedExams).map(([k, val]) => (
                    <div
                      key={k}
                      className="rounded-lg border border-emerald-500/25 bg-emerald-950/20 p-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-emerald-300">
                          {String(val.label ?? k)}
                        </span>
                        {typeof val.audio_type === "string" && (
                          <button
                            type="button"
                            onClick={() => playAuscultationClip(String(val.audio_type))}
                            className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-0.5 text-[11px] text-emerald-200 hover:bg-emerald-500/30"
                          >
                            <Volume2 className="h-3 w-3" /> Replay Audio
                          </button>
                        )}
                      </div>
                      {k === "vitals" ? (
                        <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-xs text-slate-200">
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
              <div className="space-y-3">
                <p className="text-xs text-[var(--ab-text-muted)]">
                  Order relevant diagnostics. High-cost unnecessary tests affect stewardship score.
                </p>
                {workspace.available_investigations.map((lab) => {
                  const ordered = Boolean(revealedLabs[lab.key]);
                  return (
                    <div
                      key={lab.key}
                      className="rounded-lg border border-[var(--ab-border)] bg-[var(--ab-bg)] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-white">{lab.label}</p>
                          <p className="text-[10px] uppercase text-slate-500">
                            Cost: {lab.cost_tier ?? "medium"}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleOrderLab(lab.key)}
                          className={`rounded-lg px-3 py-1 text-xs font-medium ${
                            ordered
                              ? "border border-teal-500/30 bg-teal-500/10 text-teal-300"
                              : "bg-[#14b8a6] text-slate-950 hover:bg-[#2dd4bf]"
                          }`}
                        >
                          {ordered ? "Ordered" : "Order"}
                        </button>
                      </div>
                      {ordered && (
                        <p className="mt-2 rounded border border-white/10 bg-[#0f141c] p-2 font-mono text-xs text-emerald-200">
                          {revealedLabs[lab.key].result}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {tab === "submit" && (
              <form onSubmit={(e) => void handleSubmitDiagnosis(e)} className="space-y-4">
                <div className="rounded-lg border border-amber-500/25 bg-amber-950/30 p-3 text-xs text-amber-200">
                  Submitting permanently locks this OSCE attempt and grades against the approved
                  rubric.
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Primary Diagnosis *
                  </label>
                  <input
                    required
                    value={diagnosis}
                    onChange={(e) => setDiagnosis(e.target.value)}
                    placeholder="Enter primary diagnosis"
                    className="w-full rounded-lg border border-[var(--ab-border)] bg-[var(--ab-bg)] px-3 py-2 text-sm text-white outline-none focus:border-[#14b8a6]"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Differential Diagnoses
                  </label>
                  <input
                    value={differential}
                    onChange={(e) => setDifferential(e.target.value)}
                    placeholder="Enter differential considerations"
                    className="w-full rounded-lg border border-[var(--ab-border)] bg-[var(--ab-bg)] px-3 py-2 text-sm text-white outline-none focus:border-[#14b8a6]"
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
                    placeholder="Outline immediate stabilization, pharmacotherapy, and specialist/follow-up plan"
                    className="w-full rounded-lg border border-[var(--ab-border)] bg-[var(--ab-bg)] px-3 py-2 text-sm text-white outline-none focus:border-[#14b8a6]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#14b8a6] py-2.5 text-sm font-semibold text-slate-950 hover:bg-[#2dd4bf] disabled:opacity-50"
                >
                  <Activity className="h-4 w-4" />
                  {submitting ? "Grading OSCE Attempt..." : "Lock & Submit Assessment"}
                </button>
              </form>
            )}
          </div>

          {/* Chat Footer + 1-Click Clinical Question Chips */}
          {tab === "consult" && (
            <div className="border-t border-[var(--ab-border)] p-3">
              <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={sending}
                    onClick={() => void sendMessage(q, "text")}
                    className="shrink-0 rounded-md border border-[var(--ab-border)] bg-[var(--ab-bg)] px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-teal-500/50 hover:text-white"
                  >
                    {q}
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendMessage(inputText, "text");
                }}
                className="flex items-center gap-2"
              >
                <button
                  type="button"
                  onClick={toggleVoiceMic}
                  title="Speak to patient"
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition ${
                    listening
                      ? "border-rose-400 bg-rose-500/20 text-rose-300 animate-pulse"
                      : "border-[var(--ab-border)] bg-[var(--ab-bg)] text-teal-300 hover:border-teal-400"
                  }`}
                >
                  {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>
                <input
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="Ask the patient a clinical question..."
                  className="flex-1 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-bg)] px-3 py-2 text-sm text-white outline-none focus:border-[#14b8a6]"
                />
                <button
                  type="submit"
                  disabled={sending || !inputText.trim()}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#14b8a6] text-slate-950 transition hover:bg-[#2dd4bf] disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
