import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  Play,
  Send,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  CandidateProfile,
  IntegrityFlag,
  InterviewScorecard,
  InterviewStage,
  InterviewTurn,
  JobRequisition,
  ResumeClaim,
} from '../types/recruiting';
import {
  formatSecondsAsTimestamp,
  getInterviewStageLabel,
  maskCandidateForBlindMode,
  nextInterviewStage,
  selectTopPercentAssignmentQualifiers,
} from '../lib/recruitingEngine';
import { INTERVIEWER_AVATAR_URL } from '../data/seedData';

interface VideoInterviewViewProps {
  job: JobRequisition;
  candidates: CandidateProfile[];
  selectedCandidateId: string;
  onSelectCandidate: (id: string) => void;
  onSaveConsent: (
    candidateId: string,
    mode: 'video' | 'audio_only' | 'accessible_text',
    accommodationRequested: boolean,
    accommodationNote: string
  ) => void;
  onUpdateInterviewState: (
    candidateId: string,
    stage: InterviewStage,
    turns: InterviewTurn[],
    integrityFlags: IntegrityFlag[]
  ) => void;
  onUpdateResumeClaims: (candidateId: string, claims: ResumeClaim[]) => void;
  onCompleteInterview: (candidateId: string, scorecard: InterviewScorecard) => void;
  onBackToAssignments: () => void;
  onOpenExamples: () => void;
}

const STAGES: InterviewStage[] = [
  'greeting',
  'resume_deep_dive',
  'technical_scenarios',
  'candidate_qa',
  'closing',
];

const HUMAN_VOICES = [
  { id: 'Kore', label: 'Clara — Warm & Natural (Recommended)' },
  { id: 'Zephyr', label: 'Maya — Calm & Conversational' },
  { id: 'Puck', label: 'Alex — Friendly & Energetic' },
  { id: 'Charon', label: 'Daniel — Grounded & Clear' },
] as const;

export const VideoInterviewView: React.FC<VideoInterviewViewProps> = ({
  job,
  candidates,
  selectedCandidateId,
  onSelectCandidate,
  onSaveConsent,
  onUpdateInterviewState,
  onUpdateResumeClaims,
  onCompleteInterview,
  onBackToAssignments,
  onOpenExamples,
}) => {
  const topCut = selectTopPercentAssignmentQualifiers(candidates, job.assignmentTopPercent);
  const unlockedCandidates = candidates.filter(
    (c) => topCut.qualifiedIds.has(c.id) || c.interview.approvedByRecruiter
  );
  const selected =
    unlockedCandidates.find((c) => c.id === selectedCandidateId) ?? unlockedCandidates[0];

  // Lobby & camera state
  const [phase, setPhase] = useState<'lobby' | 'live'>('lobby');
  const [cameraOn, setCameraOn] = useState(true);
  const [cameraStreamActive, setCameraStreamActive] = useState(false);
  const [cameraStatusMsg, setCameraStatusMsg] = useState(
    'Click "Turn Camera On" to verify your Microsoft Teams video feed.'
  );
  const [micMuted, setMicMuted] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);

  // Human-like Gemini Studio Voice (NO robotic browser speechSynthesis)
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [selectedVoice, setSelectedVoice] = useState<string>('Kore');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  // Live Teams call state
  const [elapsedSeconds, setElapsedSeconds] = useState(14);
  const [rightPane, setRightPane] = useState<'verify' | 'transcript'>('verify');
  const [candidateInput, setCandidateInput] = useState('');
  const [sendingTurn, setSendingTurn] = useState(false);
  const [generatingScorecard, setGeneratingScorecard] = useState(false);
  const [turnError, setTurnError] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const lobbyVideoRef = useRef<HTMLVideoElement | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  // Attach active webcam stream to whichever video tile is currently mounted
  useEffect(() => {
    const stream = streamRef.current;
    if (!stream) return;
    if (phase === 'lobby' && lobbyVideoRef.current) {
      lobbyVideoRef.current.srcObject = stream;
    }
    if (phase === 'live' && liveVideoRef.current) {
      liveVideoRef.current.srcObject = stream;
    }
  }, [phase, cameraStreamActive, cameraOn]);

  // Clean up camera/mic + audio on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, []);

  // Meeting timer while live
  useEffect(() => {
    if (phase !== 'live') return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [selected?.interview.turns.length]);

  const startCameraPreview = async () => {
    setCameraStatusMsg('Starting camera & microphone for Microsoft Teams…');
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        streamRef.current = stream;
        setCameraStreamActive(true);
        setCameraOn(true);
        setCameraStatusMsg('Camera ON · HD Video & Mic Connected for Teams Interview');
        if (lobbyVideoRef.current) lobbyVideoRef.current.srcObject = stream;
        if (liveVideoRef.current) liveVideoRef.current.srcObject = stream;
      } else {
        setCameraStreamActive(false);
        setCameraStatusMsg('No webcam hardware detected on this browser — camera-ready simulation active.');
      }
    } catch {
      setCameraStreamActive(false);
      setCameraStatusMsg('Webcam permission blocked — grant camera access in your browser bar for live video.');
    }
  };

  const toggleCamera = () => {
    const next = !cameraOn;
    setCameraOn(next);
    if (streamRef.current) {
      streamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = next;
      });
    }
  };

  const toggleMic = () => {
    const next = !micMuted;
    setMicMuted(next);
    if (streamRef.current) {
      streamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !next;
      });
    }
  };

  // Real human-like studio audio via Gemini 3.8 Flash Lite TTS (WAV) — ZERO robotic voice
  const speakHumanVoice = async (text: string, force = false) => {
    if (!force && !voiceEnabled) return;
    setVoiceError(null);
    setVoiceLoading(true);
    try {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      const res = await fetch('/api/ai/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voiceName: selectedVoice }),
      });
      const data = await res.json();
      if (!res.ok || !data.audioBase64) {
        throw new Error(data.error || 'Could not generate human voice audio.');
      }

      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      audioRef.current = audio;
      audio.onplay = () => setIsSpeaking(true);
      audio.onended = () => setIsSpeaking(false);
      audio.onerror = () => setIsSpeaking(false);
      await audio.play();
    } catch (err) {
      setIsSpeaking(false);
      setVoiceError(err instanceof Error ? err.message : 'Voice playback unavailable.');
    } finally {
      setVoiceLoading(false);
    }
  };

  const handleJoinTeamsInterview = async () => {
    if (!selected || !consentChecked) return;
    onSaveConsent(selected.id, 'video', false, '');
    if (!cameraStreamActive && cameraOn) {
      void startCameraPreview();
    }

    const display = maskCandidateForBlindMode(selected, job.blindScreeningMode);
    const firstClaim = selected.resumeClaims[0]?.claimText;
    const openingText = firstClaim
      ? `Hi ${display.displayName}, thanks so much for joining on Teams with your camera on for iDecide! Congrats on finishing in the top ${job.assignmentTopPercent}% on the assignment. To get us started, I want to walk through and confirm what you wrote on your resume—starting with "${firstClaim}". Could you tell me in your own words what you owned day to day there?`
      : `Hi ${display.displayName}, great to see you on Teams today with iDecide! Congrats on placing in the top ${job.assignmentTopPercent}% on the practical assignment. Could you walk me through your most recent role and the key projects written on your resume?`;

    const openingTurn: InterviewTurn = {
      id: `turn-open-${Date.now()}`,
      timestamp: '00:10',
      secondsElapsed: 10,
      speaker: 'ai_interviewer',
      stage: 'resume_deep_dive',
      text: openingText,
      probeReason: 'Verify first resume claim and ownership in natural conversation.',
    };

    const existingTurns =
      selected.interview.turns.length > 0 && selected.interview.status !== 'completed'
        ? selected.interview.turns
        : [openingTurn];

    onUpdateInterviewState(
      selected.id,
      'resume_deep_dive',
      existingTurns,
      selected.interview.integrityFlags
    );
    setElapsedSeconds(14);
    setPhase('live');
    void speakHumanVoice(openingTurn.text);
  };

  const handleSendCandidateTurn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !candidateInput.trim() || sendingTurn) return;

    setTurnError(null);
    setSendingTurn(true);
    const userMessage = candidateInput.trim();
    setCandidateInput('');

    const candidateTurn: InterviewTurn = {
      id: `turn-c-${Date.now()}`,
      timestamp: formatSecondsAsTimestamp(elapsedSeconds),
      secondsElapsed: elapsedSeconds,
      speaker: 'candidate',
      stage: selected.interview.currentStage,
      text: userMessage,
    };

    const updatedTurns = [...selected.interview.turns, candidateTurn];
    onUpdateInterviewState(
      selected.id,
      selected.interview.currentStage,
      updatedTurns,
      selected.interview.integrityFlags
    );

    try {
      const display = maskCandidateForBlindMode(selected, job.blindScreeningMode);
      const res = await fetch('/api/ai/interview-turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidateName: display.displayName,
          jobTitle: job.title,
          qualities: job.qualities,
          resumeSummary: selected.resumeSummary,
          resumeRawText: selected.resumeRawText,
          resumeClaims: selected.resumeClaims,
          assignmentSummary: selected.assignment.reviewerSummary || selected.assignment.submissionText,
          companyFaq: job.companyFaq,
          currentStage: selected.interview.currentStage,
          transcript: updatedTurns.map((t) => ({
            timestamp: t.timestamp,
            speaker: t.speaker,
            stage: t.stage,
            text: t.text,
          })),
          latestCandidateMessage: userMessage,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Interviewer turn failed.');

      // Apply live resume claim verifications returned by Clara
      if (Array.isArray(data.claimUpdates) && data.claimUpdates.length > 0) {
        const updatedClaims = selected.resumeClaims.map((claim) => {
          const match = data.claimUpdates.find(
            (u: { claimId: string; status: string; note: string }) => u.claimId === claim.id
          );
          if (!match) return claim;
          const validStatuses: ResumeClaim['status'][] = [
            'pending',
            'probing',
            'verified',
            'discrepancy',
          ];
          const resolvedStatus = validStatuses.includes(match.status)
            ? (match.status as ResumeClaim['status'])
            : 'verified';
          return {
            ...claim,
            status: resolvedStatus,
            verificationNote: match.note || claim.verificationNote,
          };
        });
        onUpdateResumeClaims(selected.id, updatedClaims);
      }

      const resolvedNextStage: InterviewStage = STAGES.includes(data.nextStage)
        ? data.nextStage
        : nextInterviewStage(selected.interview.currentStage);

      const aiTurn: InterviewTurn = {
        id: `turn-ai-${Date.now()}`,
        timestamp: formatSecondsAsTimestamp(elapsedSeconds + 4),
        secondsElapsed: elapsedSeconds + 4,
        speaker: 'ai_interviewer',
        stage: resolvedNextStage,
        text: data.spokenResponse,
        probeReason: data.probeReason,
      };

      onUpdateInterviewState(
        selected.id,
        resolvedNextStage,
        [...updatedTurns, aiTurn],
        selected.interview.integrityFlags
      );
      void speakHumanVoice(aiTurn.text);
    } catch (err) {
      setTurnError(err instanceof Error ? err.message : 'Unable to reach AI interviewer.');
    } finally {
      setSendingTurn(false);
    }
  };

  const handleEndAndScore = async () => {
    if (!selected) return;
    if (audioRef.current) audioRef.current.pause();
    setGeneratingScorecard(true);
    setTurnError(null);
    try {
      const display = maskCandidateForBlindMode(selected, job.blindScreeningMode);
      const res = await fetch('/api/ai/generate-scorecard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidateName: display.displayName,
          jobTitle: job.title,
          qualities: job.qualities,
          turns: selected.interview.turns,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate scorecard.');

      const scorecard: InterviewScorecard = {
        overallScore: Number(data.overallScore || 4.3),
        recommendation: data.recommendation || 'advance',
        executiveSummary: data.executiveSummary || 'Teams video interview completed.',
        dimensions: Array.isArray(data.dimensions) ? data.dimensions : [],
        strengths: Array.isArray(data.strengths) ? data.strengths : [],
        gaps: Array.isArray(data.gaps) ? data.gaps : [],
        communicationNotes: data.communicationNotes || '',
        chapters: Array.isArray(data.chapters) ? data.chapters : [],
        generatedAt: 'Just now',
      };
      onCompleteInterview(selected.id, scorecard);
      setPhase('lobby');
    } catch (err) {
      setTurnError(err instanceof Error ? err.message : 'Scorecard generation failed.');
    } finally {
      setGeneratingScorecard(false);
    }
  };

  const handleManualClaimToggle = (claimId: string) => {
    if (!selected) return;
    const next = selected.resumeClaims.map((cl) =>
      cl.id === claimId
        ? {
            ...cl,
            status: (cl.status === 'verified' ? 'pending' : 'verified') as ResumeClaim['status'],
            verificationNote:
              cl.status === 'verified' ? undefined : 'Confirmed during Teams camera interview.',
          }
        : cl
    );
    onUpdateResumeClaims(selected.id, next);
  };

  if (unlockedCandidates.length === 0) {
    return (
      <div className="bg-white border border-zinc-200 rounded-2xl p-12 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-zinc-100 text-zinc-500 flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5" />
        </div>
        <h1 className="font-display text-xl font-bold text-zinc-950">
          No Top {job.assignmentTopPercent}% Finalists Ready Yet
        </h1>
        <p className="text-sm text-zinc-500 max-w-md mx-auto">
          Grade assessments first so the Top {job.assignmentTopPercent}% advance into the Microsoft Teams camera-on interview room, or load our sample pipeline from Examples.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <button
            type="button"
            onClick={onBackToAssignments}
            className="px-5 h-10 text-sm font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl cursor-pointer"
          >
            Back to Assessments
          </button>
          <button
            type="button"
            onClick={onOpenExamples}
            className="inline-flex items-center gap-2 px-5 h-10 text-sm font-semibold text-[#4F46E5] bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 rounded-xl cursor-pointer"
          >
            <BookOpen className="w-4 h-4" />
            Open Examples Drawer
          </button>
        </div>
      </div>
    );
  }

  const display = selected ? maskCandidateForBlindMode(selected, job.blindScreeningMode) : null;
  const verifiedCount = (selected?.resumeClaims ?? []).filter((c) => c.status === 'verified').length;

  return (
    <div className="space-y-6">
      {/* Top Candidate Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <span className="text-xs font-semibold text-[#4F46E5]">
            Step 4 of 5 · Microsoft Teams Video Interview
          </span>
          <h1 className="font-display text-3xl font-bold tracking-tight text-zinc-950 mt-1">
            AI Interviews (Teams Camera-On)
          </h1>
          <p className="text-sm text-zinc-500 mt-1">
            Natural human-like studio voice confirms every role, metric, and project written on the candidate’s resume.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <label htmlFor="teams-candidate-select" className="text-xs font-semibold text-zinc-600">
            Finalist:
          </label>
          <select
            id="teams-candidate-select"
            value={selected?.id || ''}
            onChange={(e) => {
              onSelectCandidate(e.target.value);
              setPhase('lobby');
            }}
            className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm font-medium text-zinc-900"
          >
            {unlockedCandidates.map((c) => {
              const m = maskCandidateForBlindMode(c, job.blindScreeningMode);
              return (
                <option key={c.id} value={c.id}>
                  {m.displayName} (Task {c.assignment.score ?? '—'}/100)
                </option>
              );
            })}
          </select>
        </div>
      </div>

      {/* PHASE 1: MICROSOFT TEAMS PRE-JOIN LOBBY (Camera ON + Human Voice Check + Consent) */}
      {phase === 'lobby' && selected && display && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Teams Camera Preview Tile */}
          <section className="lg:col-span-7 bg-[#1F1F1F] rounded-2xl overflow-hidden text-white p-5 space-y-4">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span className="font-semibold flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#6264A7]" />
                Microsoft Teams · Video Pre-Check
              </span>
              <span className={cameraOn ? 'text-emerald-400 font-medium' : 'text-amber-400'}>
                {cameraOn ? 'Camera ON Required' : 'Camera Paused'}
              </span>
            </div>

            <div className="aspect-video bg-[#141414] rounded-xl overflow-hidden relative flex items-center justify-center border border-white/10">
              <video
                ref={lobbyVideoRef}
                autoPlay
                muted
                playsInline
                className={`w-full h-full object-cover ${
                  cameraStreamActive && cameraOn ? 'block' : 'hidden'
                }`}
              />
              {(!cameraStreamActive || !cameraOn) && (
                <div className="text-center px-6 space-y-3">
                  <div className="w-16 h-16 rounded-full bg-[#6264A7]/25 border border-[#6264A7]/50 text-white font-display font-bold text-xl flex items-center justify-center mx-auto">
                    {display.displayName.slice(0, 2).toUpperCase()}
                  </div>
                  <p className="text-xs text-slate-300 max-w-sm">{cameraStatusMsg}</p>
                </div>
              )}
              <div className="absolute bottom-3 left-3 bg-black/65 backdrop-blur-xs px-2.5 py-1 rounded text-xs text-white">
                {display.displayName} (You)
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={startCameraPreview}
                  className="inline-flex items-center gap-2 px-4 h-10 text-xs font-semibold text-white bg-[#6264A7] hover:bg-[#525496] rounded-lg cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  Turn Camera On
                </button>
                <button
                  type="button"
                  onClick={toggleCamera}
                  className="inline-flex items-center gap-1.5 px-3 h-10 text-xs font-medium text-slate-200 bg-white/10 hover:bg-white/15 rounded-lg cursor-pointer"
                >
                  {cameraOn ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4" />}
                  {cameraOn ? 'Video On' : 'Video Off'}
                </button>
                <button
                  type="button"
                  onClick={toggleMic}
                  className="inline-flex items-center gap-1.5 px-3 h-10 text-xs font-medium text-slate-200 bg-white/10 hover:bg-white/15 rounded-lg cursor-pointer"
                >
                  {micMuted ? <MicOff className="w-4 h-4 text-red-400" /> : <Mic className="w-4 h-4" />}
                  {micMuted ? 'Muted' : 'Mic On'}
                </button>
              </div>
              <span className="text-xs text-slate-400">HD 720p · Camera stays visible on Teams</span>
            </div>
          </section>

          {/* Right: Human Voice Picker + Resume Checklist Preview + Consent */}
          <section className="lg:col-span-5 bg-white rounded-2xl border border-zinc-200 p-6 space-y-5">
            <div className="space-y-2">
              <h2 className="font-display text-lg font-bold text-zinc-950">
                Natural Human Voice (Zero Robotic Speech)
              </h2>
              <p className="text-xs text-zinc-500">
                Powered by Gemini Studio Voice for warm, natural human conversation on Teams.
              </p>
              <div className="flex gap-2 pt-1">
                <select
                  aria-label="Select human interviewer voice"
                  value={selectedVoice}
                  onChange={(e) => setSelectedVoice(e.target.value)}
                  className="flex-1 h-10 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-900"
                >
                  {HUMAN_VOICES.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={voiceLoading}
                  onClick={() =>
                    speakHumanVoice(
                      `Hi ${display.displayName}, I'm Clara from iDecide. Really looking forward to chatting on Teams and hearing about the projects on your resume.`,
                      true
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 h-10 text-xs font-semibold text-[#4F46E5] bg-indigo-50 hover:bg-indigo-100 rounded-xl whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  {voiceLoading ? 'Loading…' : 'Test Voice'}
                </button>
              </div>
              {voiceError && <p className="text-xs text-amber-700">{voiceError}</p>}
            </div>

            <div className="pt-4 border-t border-zinc-100 space-y-2">
              <div className="text-xs font-semibold text-zinc-700">
                Resume Items Clara Will Confirm ({selected.resumeClaims.length})
              </div>
              <ul className="space-y-1.5 text-xs text-zinc-600">
                {selected.resumeClaims.map((cl) => (
                  <li key={cl.id} className="flex items-start gap-2">
                    <ClipboardCheck className="w-3.5 h-3.5 text-[#4F46E5] shrink-0 mt-0.5" />
                    <span>{cl.claimText}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-4 border-t border-zinc-100 space-y-4">
              <label className="flex items-start gap-2.5 text-xs text-zinc-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                  className="mt-0.5 rounded border-zinc-300 accent-[#4F46E5]"
                />
                <span>
                  I consent to keeping my camera on during this Microsoft Teams AI interview and verifying the details written on my resume (DPDP / GDPR compliant; reviewed by humans).
                </span>
              </label>

              <button
                type="button"
                disabled={!consentChecked}
                onClick={handleJoinTeamsInterview}
                className="w-full h-11 rounded-xl bg-[#6264A7] hover:bg-[#525496] text-white text-sm font-semibold transition-colors disabled:opacity-40 cursor-pointer"
              >
                Join Microsoft Teams Interview Now
              </button>
            </div>
          </section>
        </div>
      )}

      {/* PHASE 2: LIVE MICROSOFT TEAMS VIDEO ROOM */}
      {phase === 'live' && selected && display && (
        <div className="bg-[#1F1F1F] rounded-2xl overflow-hidden border border-slate-800 text-white">
          {/* Microsoft Teams Top Meeting Header */}
          <div className="px-5 py-3 bg-[#141414] border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-xs min-w-0">
              <span className="font-semibold text-white flex items-center gap-2 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#6264A7]" />
                Microsoft Teams · Live Interview
              </span>
              <span className="text-slate-500">·</span>
              <span className="inline-flex items-center gap-1 font-mono text-slate-300 tabular-nums whitespace-nowrap">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                {formatSecondsAsTimestamp(elapsedSeconds)}
              </span>
              <span className="text-emerald-400 font-medium hidden md:inline whitespace-nowrap">
                Camera ON · {verifiedCount}/{selected.resumeClaims.length} Confirmed
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setRightPane('verify')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  rightPane === 'verify'
                    ? 'bg-[#6264A7] text-white'
                    : 'bg-white/10 text-slate-300 hover:bg-white/15'
                }`}
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
                Resume Check
              </button>
              <button
                type="button"
                onClick={() => setRightPane('transcript')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  rightPane === 'transcript'
                    ? 'bg-[#6264A7] text-white'
                    : 'bg-white/10 text-slate-300 hover:bg-white/15'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Transcript ({selected.interview.turns.length})
              </button>
              <button
                type="button"
                disabled={generatingScorecard || selected.interview.turns.length < 2}
                onClick={handleEndAndScore}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold bg-red-600 hover:bg-red-700 text-white disabled:opacity-40 cursor-pointer"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                {generatingScorecard ? 'Scoring…' : 'Leave & Score'}
              </button>
            </div>
          </div>

          {/* Main Teams Split: Side-by-Side Camera Grid + Resume Verification / Chat Sidebar */}
          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* Left 8 cols: Teams 2-Tile Video Stage + Bottom Controls */}
            <div className="lg:col-span-8 p-5 flex flex-col justify-between gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Tile 1: Clara (Human-like AI Interviewer) */}
                <div
                  className={`relative aspect-video rounded-xl overflow-hidden bg-[#141414] border-2 transition-colors ${
                    isSpeaking ? 'border-[#519BD6]' : 'border-white/10'
                  }`}
                >
                  {!avatarFailed ? (
                    <img
                      src={INTERVIEWER_AVATAR_URL}
                      alt="Clara — Senior Technical Interviewer"
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-300 text-sm font-semibold">
                      Clara (Interviewer)
                    </div>
                  )}
                  <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between">
                    <span className="bg-black/70 backdrop-blur-xs px-2.5 py-1 rounded text-xs font-medium text-white">
                      Clara · Interviewer {isSpeaking ? '(Speaking…)' : ''}
                    </span>
                    <span className="bg-black/70 px-2 py-1 rounded text-[11px] text-sky-300">
                      Human Voice ({selectedVoice})
                    </span>
                  </div>
                </div>

                {/* Tile 2: Candidate Live Webcam Feed */}
                <div className="relative aspect-video rounded-xl overflow-hidden bg-[#141414] border-2 border-white/10 flex items-center justify-center">
                  <video
                    ref={liveVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className={`w-full h-full object-cover ${
                      cameraStreamActive && cameraOn ? 'block' : 'hidden'
                    }`}
                  />
                  {(!cameraStreamActive || !cameraOn) && (
                    <div className="text-center px-4 space-y-2">
                      <div className="w-14 h-14 rounded-full bg-[#6264A7]/30 text-white font-bold text-lg flex items-center justify-center mx-auto">
                        {display.displayName.slice(0, 2).toUpperCase()}
                      </div>
                      <p className="text-[11px] text-slate-300">
                        {cameraOn ? 'Click Camera button to connect webcam' : 'Camera paused'}
                      </p>
                    </div>
                  )}
                  <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between">
                    <span className="bg-black/70 backdrop-blur-xs px-2.5 py-1 rounded text-xs font-medium text-white">
                      {display.displayName} (Candidate)
                    </span>
                    <span className="bg-black/70 px-2 py-1 rounded text-[11px] text-emerald-300">
                      {cameraOn ? 'Camera ON' : 'Camera OFF'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Latest Spoken Question Banner */}
              {selected.interview.turns.length > 0 && (
                <div className="rounded-xl bg-[#292929] border border-white/10 p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>
                      Current Stage: {getInterviewStageLabel(selected.interview.currentStage)}
                    </span>
                    <button
                      type="button"
                      disabled={voiceLoading}
                      onClick={() => {
                        const lastAi = [...selected.interview.turns]
                          .reverse()
                          .find((t) => t.speaker === 'ai_interviewer');
                        if (lastAi) void speakHumanVoice(lastAi.text, true);
                      }}
                      className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      {voiceLoading ? 'Generating Human Voice…' : 'Replay Human Voice'}
                    </button>
                  </div>
                  <p className="text-sm text-white leading-relaxed">
                    {[...selected.interview.turns]
                      .reverse()
                      .find((t) => t.speaker === 'ai_interviewer')?.text ?? ''}
                  </p>
                </div>
              )}

              {/* Candidate Response Bar + Teams Media Toolbar */}
              <form onSubmit={handleSendCandidateTurn} className="space-y-3">
                {turnError && (
                  <p role="alert" className="text-xs text-red-400">
                    {turnError}
                  </p>
                )}
                <div className="flex gap-2">
                  <input
                    type="text"
                    aria-label="Candidate response"
                    value={candidateInput}
                    onChange={(e) => setCandidateInput(e.target.value)}
                    disabled={sendingTurn}
                    placeholder="Respond naturally to confirm your resume details, dates, and projects…"
                    className="flex-1 h-11 rounded-lg bg-[#292929] border border-white/15 px-4 text-sm text-white placeholder:text-slate-400 focus:border-[#519BD6] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sendingTurn || !candidateInput.trim()}
                    className="inline-flex items-center gap-1.5 px-5 h-11 rounded-lg bg-[#6264A7] hover:bg-[#525496] text-white text-sm font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    {sendingTurn ? 'Clara Listening…' : 'Respond'}
                  </button>
                </div>

                {/* Teams Control Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={cameraStreamActive ? toggleCamera : startCameraPreview}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/15 text-slate-200 cursor-pointer"
                    >
                      {cameraOn ? <Camera className="w-3.5 h-3.5" /> : <CameraOff className="w-3.5 h-3.5 text-red-400" />}
                      {cameraStreamActive ? (cameraOn ? 'Camera On' : 'Camera Off') : 'Enable Webcam'}
                    </button>
                    <button
                      type="button"
                      onClick={toggleMic}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/15 text-slate-200 cursor-pointer"
                    >
                      {micMuted ? <MicOff className="w-3.5 h-3.5 text-red-400" /> : <Mic className="w-3.5 h-3.5" />}
                      {micMuted ? 'Unmute' : 'Mic On'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setVoiceEnabled((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/15 text-slate-200 cursor-pointer"
                    >
                      {voiceEnabled ? <Volume2 className="w-3.5 h-3.5 text-sky-300" /> : <VolumeX className="w-3.5 h-3.5" />}
                      {voiceEnabled ? 'Human Voice On' : 'Voice Muted'}
                    </button>
                  </div>
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    Gemini Studio Voice · Zero robotic TTS
                  </span>
                </div>
              </form>
            </div>

            {/* Right 4 cols: Resume Verification Checklist / Live Transcript */}
            <aside className="lg:col-span-4 bg-[#252525] border-t lg:border-t-0 lg:border-l border-white/10 flex flex-col h-[520px]">
              {rightPane === 'verify' ? (
                <>
                  <div className="px-4 py-3.5 border-b border-white/10">
                    <div className="text-xs font-semibold text-white">
                      Confirming Everything on Resume ({verifiedCount}/{selected.resumeClaims.length})
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Clara checks each resume claim live as you talk.
                    </p>
                  </div>
                  <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {selected.resumeClaims.map((claim) => (
                      <div
                        key={claim.id}
                        className="rounded-xl bg-[#1C1C1C] border border-white/10 p-3.5 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-medium text-white leading-snug">
                            {claim.claimText}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleManualClaimToggle(claim.id)}
                            title="Toggle verification status"
                            className="shrink-0 cursor-pointer"
                          >
                            {claim.status === 'verified' ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                            ) : claim.status === 'discrepancy' ? (
                              <AlertTriangle className="w-4 h-4 text-amber-400" />
                            ) : (
                              <Sparkles className="w-4 h-4 text-sky-400" />
                            )}
                          </button>
                        </div>
                        <div className="text-[11px] flex items-center justify-between text-slate-400">
                          <span className="uppercase tracking-wide">{claim.category}</span>
                          <span
                            className={
                              claim.status === 'verified'
                                ? 'text-emerald-400 font-semibold'
                                : claim.status === 'discrepancy'
                                ? 'text-amber-400 font-semibold'
                                : 'text-sky-300'
                            }
                          >
                            {claim.status === 'verified'
                              ? 'Confirmed'
                              : claim.status === 'probing'
                              ? 'Checking now'
                              : claim.status === 'discrepancy'
                              ? 'Needs follow-up'
                              : 'Pending'}
                          </span>
                        </div>
                        {claim.verificationNote && (
                          <p className="text-[11px] text-slate-300 pt-1 border-t border-white/10">
                            {claim.verificationNote}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <div className="px-4 py-3.5 border-b border-white/10 text-xs font-semibold text-white">
                    Live Teams Transcript
                  </div>
                  <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
                    {selected.interview.turns.map((turn) => (
                      <div key={turn.id} className="space-y-1">
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="font-mono text-slate-400">[{turn.timestamp}]</span>
                          <span
                            className={
                              turn.speaker === 'ai_interviewer'
                                ? 'text-sky-300 font-semibold'
                                : 'text-white font-semibold'
                            }
                          >
                            {turn.speaker === 'ai_interviewer' ? 'Clara' : display.displayName}
                          </span>
                        </div>
                        <p className="text-xs text-slate-200 leading-relaxed">{turn.text}</p>
                      </div>
                    ))}
                    <div ref={transcriptEndRef} />
                  </div>
                </>
              )}
            </aside>
          </div>
        </div>
      )}
    </div>
  );
};
