import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  Copy,
  ImagePlus,
  Mic,
  RefreshCw,
  RotateCcw,
  Send,
  Square,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  AgentChatMessage,
  AgentExtractedData,
  BusinessContact,
  CategoryMode,
  ContactCategory,
  OccasionType,
  PersonalContact,
  ScannedContactCandidate,
  SpecialOccasion,
} from '../types';
import {
  parseWithAgent,
  scanContactsFromImage,
  transcribeVoiceNote,
} from '../services/aiService';
import { formatMonthDayFull, isValidMonthDay } from '../utils/dates';

interface AIAgentViewProps {
  categoryMode: CategoryMode;
  personalContacts: PersonalContact[];
  businessContacts: BusinessContact[];
  occasions: SpecialOccasion[];
  onSavePersonal: (payload: {
    name: string;
    relationship: string;
    importantDate: string;
    importantDateLabel: string;
    importantDateYear: string;
    occasionType: OccasionType;
    memories: string;
    phone: string;
    email: string;
    socialMedia: string;
    giftIdeas: string;
    location: string;
  }) => Promise<string>;
  onSaveBusiness: (payload: {
    name: string;
    businessName: string;
    relationship: string;
    importantDate: string;
    importantDateLabel: string;
    importantDateYear: string;
    occasionType: OccasionType;
    businessNotes: string;
    phone: string;
    email: string;
    channels: string;
    accountTier: string;
  }) => Promise<string>;
  onUpdatePersonal: (contact: PersonalContact) => Promise<void>;
  onUpdateBusiness: (contact: BusinessContact) => Promise<void>;
}

const INITIAL_MESSAGE: AgentChatMessage = {
  id: 'welcome',
  role: 'assistant',
  text: 'I am connected directly to your Personal Contacts Table, Business Contacts Table, Special Occasions Table, and Special Messages Library. Type, record a voice note, or use the Camera to snap a photo of a friends or customer list—I will extract every entry and add it to People & Contacts.',
};

interface EditableScannedRow extends ScannedContactCandidate {
  included: boolean;
}

export const AIAgentView: React.FC<AIAgentViewProps> = ({
  categoryMode,
  personalContacts,
  businessContacts,
  occasions,
  onSavePersonal,
  onSaveBusiness,
  onUpdatePersonal,
  onUpdateBusiness,
}) => {
  const [messages, setMessages] = useState<AgentChatMessage[]>([INITIAL_MESSAGE]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [savingMsgId, setSavingMsgId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Batch editable rows keyed by assistant message id
  const [scannedDrafts, setScannedDrafts] = useState<Record<string, EditableScannedRow[]>>({});

  // Camera & List Scanner Modal state
  const [scannerOpen, setScannerOpen] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedDataUrl, setCapturedDataUrl] = useState<string | null>(null);
  const [capturedMimeType, setCapturedMimeType] = useState<string>('image/jpeg');
  const [scannerHint, setScannerHint] = useState('');
  const [scanningImage, setScanningImage] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopCameraStream = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, []);

  const startLiveCamera = async () => {
    setCameraError(null);
    setCapturedDataUrl(null);
    stopCameraStream();
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      cameraStreamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch {
      setCameraError(
        'Camera access was blocked or unavailable on this device. You can still upload a photo or screenshot of your list below.',
      );
    }
  };

  const captureCameraFrame = () => {
    const video = videoRef.current;
    if (!video) return;
    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    setCapturedDataUrl(dataUrl);
    setCapturedMimeType('image/jpeg');
    stopCameraStream();
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCameraError(null);
    stopCameraStream();
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      if (result) {
        setCapturedDataUrl(result);
        setCapturedMimeType(file.type || 'image/jpeg');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const closeScannerModal = () => {
    stopCameraStream();
    setScannerOpen(false);
    setCapturedDataUrl(null);
    setScannerHint('');
    setCameraError(null);
  };

  const handleScanCapturedList = async () => {
    if (!capturedDataUrl) return;
    setScanningImage(true);
    setCameraError(null);
    setError(null);

    const userMsgId = `u_scan_${Date.now()}`;
    const userMsg: AgentChatMessage = {
      id: userMsgId,
      role: 'user',
      text: scannerHint.trim()
        ? `Scanned contact list photo (${scannerHint.trim()})`
        : 'Scanned friends / customer list photo via camera',
      scannedImagePreview: capturedDataUrl,
    };

    try {
      const res = await scanContactsFromImage({
        imageBase64: capturedDataUrl,
        mimeType: capturedMimeType,
        allowedMode: categoryMode,
        userHint: scannerHint,
      });

      const assistantMsgId = `a_scan_${Date.now()}`;
      const assistantMsg: AgentChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        actionType: 'scan_list',
        text:
          res.reply ||
          (res.contacts.length > 0
            ? `Extracted ${res.contacts.length} contact${res.contacts.length === 1 ? '' : 's'} from your photo. Review and click Add Selected to People & Contacts below.`
            : 'I could not clearly read any names from that image. Try retaking the photo in bright light with crisp text.'),
        scannedContacts: res.contacts,
      };

      setScannedDrafts((prev) => ({
        ...prev,
        [assistantMsgId]: res.contacts.map((c) => ({
          ...c,
          included: Boolean(c.name?.trim()),
        })),
      }));

      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      closeScannerModal();
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Unable to scan image.');
    } finally {
      setScanningImage(false);
    }
  };

  const updateDraftField = (
    msgId: string,
    index: number,
    patch: Partial<EditableScannedRow>,
  ) => {
    setScannedDrafts((prev) => ({
      ...prev,
      [msgId]: (prev[msgId] || []).map((row, idx) =>
        idx === index ? { ...row, ...patch } : row,
      ),
    }));
  };

  const handleSaveScannedBatch = async (msgId: string) => {
    const rows = (scannedDrafts[msgId] || []).filter((r) => r.included && r.name.trim());
    if (rows.length === 0) {
      setError('Select at least one extracted contact with a name before adding.');
      return;
    }

    setSavingMsgId(msgId);
    setError(null);
    let savedCount = 0;

    try {
      for (const row of rows) {
        const finalDate = isValidMonthDay(row.importantDate) ? row.importantDate : '01-01';
        const finalLabel =
          row.importantDateLabel ||
          (isValidMonthDay(row.importantDate) ? row.occasionType || 'Birthday' : 'Date TBD');
        const targetCategory: ContactCategory =
          categoryMode === 'personal'
            ? 'personal'
            : categoryMode === 'business'
              ? 'business'
              : row.category === 'business'
                ? 'business'
                : 'personal';

        if (targetCategory === 'personal') {
          await onSavePersonal({
            name: row.name.trim(),
            relationship: row.relationship || 'Friend',
            importantDate: finalDate,
            importantDateLabel: finalLabel,
            importantDateYear: row.importantDateYear || '',
            occasionType: row.occasionType || 'Birthday',
            memories: row.notesOrMemories || '',
            phone: row.phone || '',
            email: row.email || '',
            socialMedia: row.socialOrChannels || '',
            giftIdeas: row.giftIdeasOrTier || '',
            location: row.location || '',
          });
        } else {
          await onSaveBusiness({
            name: row.name.trim(),
            businessName: row.businessName || '',
            relationship: row.relationship || 'Customer',
            importantDate: finalDate,
            importantDateLabel: finalLabel,
            importantDateYear: row.importantDateYear || '',
            occasionType: row.occasionType || 'Customer Milestone',
            businessNotes: row.notesOrMemories || '',
            phone: row.phone || '',
            email: row.email || '',
            channels: row.socialOrChannels || '',
            accountTier: row.giftIdeasOrTier || 'Active',
          });
        }
        savedCount += 1;
      }

      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, savedScannedCount: savedCount } : m)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save scanned contacts.');
    } finally {
      setSavingMsgId(null);
    }
  };

  const sendMessageText = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || thinking) return;

    setError(null);
    const userMsg: AgentChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setThinking(true);

    try {
      const apiMessages = nextHistory
        .filter((m) => m.id !== 'welcome')
        .map((m) => ({ role: m.role, text: m.text }));

      const res = await parseWithAgent(apiMessages, categoryMode, {
        personalContacts,
        businessContacts,
        occasions,
      });

      const assistantMsg: AgentChatMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        text: res.reply,
        actionType: res.actionType,
        targetContactId: res.targetContactId,
        category: res.category,
        readyToSave: res.readyToSave,
        missingFields: res.missingFields,
        extracted: res.extracted,
        matchedRecords: res.matchedRecords,
        recommendedMessage: res.recommendedMessage,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach AI Agent.');
    } finally {
      setThinking(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessageText(input);
  };

  const toggleRecording = async () => {
    setError(null);
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        setTranscribing(true);
        try {
          const reader = new FileReader();
          const base64: string = await new Promise((resolve, reject) => {
            reader.onloadend = () => {
              const result = String(reader.result || '');
              resolve(result.split(',')[1] || '');
            };
            reader.onerror = () => reject(new Error('Failed to read audio recording.'));
            reader.readAsDataURL(blob);
          });

          const transcript = await transcribeVoiceNote(base64, mimeType);
          if (transcript) {
            setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
          } else {
            setError('Could not detect speech in that voice note. Please try again.');
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Voice note transcription failed.');
        } finally {
          setTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError('Microphone permission is needed to record voice notes.');
    }
  };

  const updateExtractedCategory = (msgId: string, cat: ContactCategory) => {
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, category: cat } : m)));
  };

  const handleConfirmSaveNew = async (
    msgId: string,
    category: ContactCategory,
    extracted: AgentExtractedData,
  ) => {
    if (!extracted.name.trim()) {
      setError('A contact name is required before saving.');
      return;
    }
    if (!isValidMonthDay(extracted.importantDate)) {
      setError('Please provide the month and day (e.g. December 15) before saving.');
      return;
    }
    setSavingMsgId(msgId);
    setError(null);
    try {
      let savedId = '';
      if (category === 'personal') {
        savedId = await onSavePersonal({
          name: extracted.name,
          relationship: extracted.relationship || 'Friend',
          importantDate: extracted.importantDate,
          importantDateLabel: extracted.importantDateLabel || extracted.occasionType || 'Birthday',
          importantDateYear: extracted.importantDateYear || '',
          occasionType: extracted.occasionType || 'Birthday',
          memories: extracted.notesOrMemories || '',
          phone: extracted.phone || '',
          email: extracted.email || '',
          socialMedia: extracted.socialOrChannels || '',
          giftIdeas: extracted.giftIdeasOrTier || '',
          location: extracted.location || '',
        });
      } else {
        savedId = await onSaveBusiness({
          name: extracted.name,
          businessName: extracted.businessName || '',
          relationship: extracted.relationship || 'Client',
          importantDate: extracted.importantDate,
          importantDateLabel: extracted.importantDateLabel || extracted.occasionType || 'Birthday',
          importantDateYear: extracted.importantDateYear || '',
          occasionType: extracted.occasionType || 'Birthday',
          businessNotes: extracted.notesOrMemories || '',
          phone: extracted.phone || '',
          email: extracted.email || '',
          channels: extracted.socialOrChannels || '',
          accountTier: extracted.giftIdeasOrTier || 'Active',
        });
      }

      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, savedContactId: savedId } : m)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save contact row.');
    } finally {
      setSavingMsgId(null);
    }
  };

  const handleConfirmUpdateRow = async (
    msgId: string,
    category: ContactCategory,
    targetId: string,
    extracted: AgentExtractedData,
  ) => {
    setSavingMsgId(msgId);
    setError(null);
    try {
      if (category === 'personal') {
        const orig = personalContacts.find(
          (c) => c.id === targetId || c.name.toLowerCase() === extracted.name.toLowerCase(),
        );
        if (!orig) {
          setError('Could not locate that row in Personal Contacts Table.');
          return;
        }
        await onUpdatePersonal({
          ...orig,
          name: extracted.name || orig.name,
          relationship: extracted.relationship || orig.relationship,
          importantDate: isValidMonthDay(extracted.importantDate)
            ? extracted.importantDate
            : orig.importantDate,
          importantDateLabel: extracted.importantDateLabel || orig.importantDateLabel,
          memories: extracted.notesOrMemories || orig.memories,
          phone: extracted.phone || orig.phone,
          email: extracted.email || orig.email,
          socialMedia: extracted.socialOrChannels || orig.socialMedia,
          giftIdeas: extracted.giftIdeasOrTier || orig.giftIdeas,
          location: extracted.location || orig.location,
        });
      } else {
        const orig = businessContacts.find(
          (c) => c.id === targetId || c.name.toLowerCase() === extracted.name.toLowerCase(),
        );
        if (!orig) {
          setError('Could not locate that row in Business Contacts Table.');
          return;
        }
        await onUpdateBusiness({
          ...orig,
          name: extracted.name || orig.name,
          businessName: extracted.businessName || orig.businessName,
          relationship: extracted.relationship || orig.relationship,
          importantDate: isValidMonthDay(extracted.importantDate)
            ? extracted.importantDate
            : orig.importantDate,
          importantDateLabel: extracted.importantDateLabel || orig.importantDateLabel,
          businessNotes: extracted.notesOrMemories || orig.businessNotes,
          phone: extracted.phone || orig.phone,
          email: extracted.email || orig.email,
          channels: extracted.socialOrChannels || orig.channels,
          accountTier: extracted.giftIdeasOrTier || orig.accountTier,
        });
      }
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, updatedApplied: true } : m)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update contact row.');
    } finally {
      setSavingMsgId(null);
    }
  };

  const resetChat = () => {
    setMessages([INITIAL_MESSAGE]);
    setScannedDrafts({});
    setInput('');
    setError(null);
  };

  const examplePrompts = [
    'John is my childhood friend. His birthday is December 15. We grew up together and attended the same secondary school.',
    'James is a regular customer whose birthday is January 12 and he purchases monthly.',
    'Who has a birthday coming up soon in my tables?',
    'Recommend a personalized birthday message for John from the message library.',
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">AI Relationship Agent</h1>
          <p className="mt-1 text-sm text-slate-600">
            Speak, type, or use the Camera to scan a friends or customer list—Kee Pup adds every
            person into People &amp; Contacts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setScannerOpen(true);
              void startLiveCamera();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Scan List with Camera</span>
          </button>
          <button
            type="button"
            onClick={resetChat}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 w-fit cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>New Conversation</span>
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl flex flex-col min-h-[540px] max-h-[72vh]">
        {messages.length === 1 && (
          <div className="px-6 pt-5 pb-3 border-b border-slate-100">
            <p className="text-xs font-medium text-slate-500 mb-2">
              Try adding, querying, updating, or scanning a photo of your contact list:
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {examplePrompts.map((prompt, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => void sendMessageText(prompt)}
                  className="text-left p-3 rounded-lg border border-slate-200 bg-slate-50 hover:border-teal-700 text-xs text-slate-700 leading-relaxed transition-colors cursor-pointer"
                >
                  &ldquo;{prompt}&rdquo;
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            const showAddOrUpdateCard =
              !isUser &&
              (msg.actionType === 'add' || msg.actionType === 'update' || !msg.actionType) &&
              msg.extracted &&
              msg.extracted.name;
            const batchRows = scannedDrafts[msg.id] || [];

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-2xl rounded-xl px-4 py-3 text-sm leading-relaxed ${
                    isUser
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-900 border border-slate-200'
                  }`}
                >
                  {msg.scannedImagePreview && (
                    <img
                      src={msg.scannedImagePreview}
                      alt="Captured contact list"
                      className="mb-2 max-h-40 rounded-lg border border-slate-700 object-contain"
                    />
                  )}
                  <p>{msg.text}</p>
                </div>

                {/* Scanned Photo Contact List Batch Importer */}
                {!isUser && msg.actionType === 'scan_list' && batchRows.length > 0 && (
                  <div className="mt-3 max-w-4xl w-full bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-teal-700">
                          Camera Scan Extraction ({batchRows.length} detected)
                        </p>
                        <h3 className="font-display text-base font-semibold text-slate-900">
                          Review &amp; Add to People &amp; Contacts
                        </h3>
                      </div>
                      {msg.savedScannedCount ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-green-700">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            Added {msg.savedScannedCount} contact
                            {msg.savedScannedCount === 1 ? '' : 's'} to People &amp; Contacts
                          </span>
                        </span>
                      ) : (
                        <span className="text-xs text-slate-500">
                          Edit any column inline before saving
                        </span>
                      )}
                    </div>

                    <div className="space-y-3">
                      {batchRows.map((row, idx) => (
                        <div
                          key={`${msg.id}_row_${idx}`}
                          className={`p-3.5 rounded-lg border text-xs space-y-2.5 ${
                            row.included
                              ? 'bg-slate-50 border-slate-200'
                              : 'bg-white border-slate-100 opacity-60'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="inline-flex items-center gap-2 font-semibold text-slate-900 cursor-pointer">
                              <input
                                type="checkbox"
                                disabled={Boolean(msg.savedScannedCount)}
                                checked={row.included}
                                onChange={(e) =>
                                  updateDraftField(msg.id, idx, { included: e.target.checked })
                                }
                                className="w-4 h-4 accent-teal-700 cursor-pointer"
                              />
                              <span>Entry #{idx + 1}</span>
                            </label>

                            {(categoryMode === 'both' || categoryMode === 'unset') && (
                              <div className="flex items-center gap-1 p-0.5 bg-white border border-slate-200 rounded-lg">
                                <button
                                  type="button"
                                  disabled={Boolean(msg.savedScannedCount)}
                                  onClick={() =>
                                    updateDraftField(msg.id, idx, { category: 'personal' })
                                  }
                                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                                    row.category === 'personal'
                                      ? 'bg-slate-900 text-white'
                                      : 'text-slate-600'
                                  }`}
                                >
                                  Personal
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(msg.savedScannedCount)}
                                  onClick={() =>
                                    updateDraftField(msg.id, idx, { category: 'business' })
                                  }
                                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                                    row.category === 'business'
                                      ? 'bg-slate-900 text-white'
                                      : 'text-slate-600'
                                  }`}
                                >
                                  Business
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                            <div>
                              <label className="block text-[11px] text-slate-500 mb-0.5">Name</label>
                              <input
                                type="text"
                                disabled={Boolean(msg.savedScannedCount)}
                                value={row.name}
                                onChange={(e) =>
                                  updateDraftField(msg.id, idx, { name: e.target.value })
                                }
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-500 mb-0.5">
                                Relationship
                              </label>
                              <input
                                type="text"
                                disabled={Boolean(msg.savedScannedCount)}
                                value={row.relationship}
                                onChange={(e) =>
                                  updateDraftField(msg.id, idx, { relationship: e.target.value })
                                }
                                placeholder="Friend / Customer"
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-500 mb-0.5">
                                Date (MM-DD)
                              </label>
                              <input
                                type="text"
                                disabled={Boolean(msg.savedScannedCount)}
                                value={row.importantDate}
                                onChange={(e) =>
                                  updateDraftField(msg.id, idx, { importantDate: e.target.value })
                                }
                                placeholder="MM-DD (e.g. 12-15)"
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded text-xs tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-500 mb-0.5">
                                Phone
                              </label>
                              <input
                                type="text"
                                disabled={Boolean(msg.savedScannedCount)}
                                value={row.phone}
                                onChange={(e) =>
                                  updateDraftField(msg.id, idx, { phone: e.target.value })
                                }
                                placeholder="Phone number"
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-500 mb-0.5">
                                Email
                              </label>
                              <input
                                type="text"
                                disabled={Boolean(msg.savedScannedCount)}
                                value={row.email}
                                onChange={(e) =>
                                  updateDraftField(msg.id, idx, { email: e.target.value })
                                }
                                placeholder="Email address"
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded text-xs"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[11px] text-slate-500 mb-0.5">
                                {row.category === 'business'
                                  ? 'Business Notes / Customer Preferences'
                                  : 'Personal Memories / Notes'}
                              </label>
                              <input
                                type="text"
                                disabled={Boolean(msg.savedScannedCount)}
                                value={row.notesOrMemories}
                                onChange={(e) =>
                                  updateDraftField(msg.id, idx, {
                                    notesOrMemories: e.target.value,
                                  })
                                }
                                placeholder="Notes extracted from list..."
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-500 mb-0.5">
                                Social / Channels / Business Name
                              </label>
                              <input
                                type="text"
                                disabled={Boolean(msg.savedScannedCount)}
                                value={
                                  row.socialOrChannels || row.businessName || ''
                                }
                                onChange={(e) =>
                                  updateDraftField(msg.id, idx, {
                                    socialOrChannels: e.target.value,
                                  })
                                }
                                placeholder="Handles, channels, company..."
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded text-xs"
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {!msg.savedScannedCount && (
                      <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200">
                        <p className="text-[11px] text-slate-500">
                          Rows without a visible date will save with Date TBD (01-01) so you can
                          update them anytime in People &amp; Contacts.
                        </p>
                        <button
                          type="button"
                          disabled={savingMsgId === msg.id}
                          onClick={() => void handleSaveScannedBatch(msg.id)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer shrink-0"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>
                            {savingMsgId === msg.id
                              ? 'Adding Contacts...'
                              : `Add Selected (${batchRows.filter((r) => r.included && r.name.trim()).length}) to People & Contacts`}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Matched Table Records for Retrieve */}
                {!isUser && msg.matchedRecords && msg.matchedRecords.length > 0 && (
                  <div className="mt-3 max-w-2xl w-full bg-white border border-slate-300 rounded-xl overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                          <th className="py-2 px-3 border-r border-slate-200">Table</th>
                          <th className="py-2 px-3 border-r border-slate-200">Name</th>
                          <th className="py-2 px-3 border-r border-slate-200">Relationship</th>
                          <th className="py-2 px-3 border-r border-slate-200">Date</th>
                          <th className="py-2 px-3">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {msg.matchedRecords.map((r) => (
                          <tr key={r.id}>
                            <td className="py-2 px-3 border-r border-slate-200 capitalize text-slate-600">
                              {r.category}
                            </td>
                            <td className="py-2 px-3 border-r border-slate-200 font-semibold text-slate-900">
                              {r.name}
                            </td>
                            <td className="py-2 px-3 border-r border-slate-200 text-slate-700">
                              {r.relationship}
                            </td>
                            <td className="py-2 px-3 border-r border-slate-200 tabular-nums">
                              {formatMonthDayFull(r.importantDate)}
                            </td>
                            <td className="py-2 px-3 text-slate-600">{r.summary}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Recommended Library Message Card */}
                {!isUser &&
                  msg.recommendedMessage &&
                  msg.recommendedMessage.personalizedBody && (
                    <div className="mt-3 max-w-2xl w-full bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs text-teal-700 font-semibold">
                            Recommended from Special Messages · {msg.recommendedMessage.category}
                          </p>
                          <h3 className="font-display text-sm font-semibold text-slate-900 mt-0.5">
                            {msg.recommendedMessage.templateTitle} →{' '}
                            {msg.recommendedMessage.recipientName}
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard.writeText(
                              msg.recommendedMessage!.personalizedBody,
                            );
                            setCopiedId(msg.id);
                            setTimeout(() => setCopiedId(null), 1500);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                        >
                          {copiedId === msg.id ? (
                            <Check className="w-3.5 h-3.5 text-green-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                      <p className="text-xs font-medium text-slate-700">
                        Subject: {msg.recommendedMessage.personalizedSubject}
                      </p>
                      <p className="text-sm text-slate-800 leading-relaxed p-3 rounded-lg bg-slate-50 border border-slate-200">
                        {msg.recommendedMessage.personalizedBody}
                      </p>
                    </div>
                  )}

                {/* Extracted Add / Update Table Row Card */}
                {showAddOrUpdateCard && msg.extracted && (
                  <div className="mt-3 max-w-2xl w-full bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-xs text-slate-500">
                          {msg.actionType === 'update' ? 'Update Row in' : 'New Row for'}{' '}
                          {msg.category === 'business'
                            ? 'B. Business Contacts Table'
                            : 'A. Personal Contacts Table'}
                        </p>
                        <h3 className="font-display text-base font-semibold text-slate-900">
                          {msg.extracted.name}
                          {msg.extracted.businessName ? ` · ${msg.extracted.businessName}` : ''}
                        </h3>
                      </div>

                      {!msg.savedContactId &&
                        !msg.updatedApplied &&
                        msg.actionType !== 'update' &&
                        (categoryMode === 'both' || categoryMode === 'unset') && (
                          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                            <button
                              type="button"
                              onClick={() => updateExtractedCategory(msg.id, 'personal')}
                              className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                                msg.category === 'personal'
                                  ? 'bg-white text-slate-900 shadow-sm'
                                  : 'text-slate-600'
                              }`}
                            >
                              Personal Table
                            </button>
                            <button
                              type="button"
                              onClick={() => updateExtractedCategory(msg.id, 'business')}
                              className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                                msg.category === 'business'
                                  ? 'bg-white text-slate-900 shadow-sm'
                                  : 'text-slate-600'
                              }`}
                            >
                              Business Table
                            </button>
                          </div>
                        )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <span className="text-slate-500 block">Relationship</span>
                        <span className="font-medium text-slate-900">
                          {msg.extracted.relationship || 'Not specified'}
                        </span>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <span className="text-slate-500 block">Important Date</span>
                        <span className="font-medium text-slate-900 tabular-nums">
                          {isValidMonthDay(msg.extracted.importantDate)
                            ? `${msg.extracted.occasionType || 'Occasion'} · ${formatMonthDayFull(msg.extracted.importantDate)}`
                            : 'Needs month & day'}
                        </span>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 sm:col-span-2">
                        <span className="text-slate-500 block">
                          {msg.category === 'business'
                            ? 'Business Notes / Customer Memories'
                            : 'Personal Memories & What Makes Them Special'}
                        </span>
                        <span className="text-slate-800">
                          {msg.extracted.notesOrMemories || 'None provided'}
                        </span>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 sm:col-span-2">
                        <span className="text-slate-500 block">Contact Details</span>
                        <span className="text-slate-800">
                          {[
                            msg.extracted.phone,
                            msg.extracted.email,
                            msg.extracted.socialOrChannels,
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'Missing — reply above to complete this column'}
                        </span>
                      </div>
                    </div>

                    {msg.missingFields &&
                      msg.missingFields.length > 0 &&
                      !msg.savedContactId &&
                      !msg.updatedApplied && (
                        <p className="text-xs text-amber-700">
                          Missing columns: {msg.missingFields.join(', ')}. Answer above to complete
                          the row, or save now and edit inline later.
                        </p>
                      )}

                    <div className="flex items-center justify-end gap-3 pt-1">
                      {msg.savedContactId || msg.updatedApplied ? (
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-green-700">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            {msg.updatedApplied
                              ? `Updated row in ${msg.category === 'business' ? 'Business' : 'Personal'} Contacts Table`
                              : `Added row to ${msg.category === 'business' ? 'Business' : 'Personal'} Contacts Table & Special Occasions Table`}
                          </span>
                        </div>
                      ) : msg.actionType === 'update' ? (
                        <button
                          type="button"
                          disabled={savingMsgId === msg.id}
                          onClick={() =>
                            handleConfirmUpdateRow(
                              msg.id,
                              msg.category || 'personal',
                              msg.targetContactId || '',
                              msg.extracted!,
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>
                            {savingMsgId === msg.id
                              ? 'Updating...'
                              : `Update Row in ${msg.category === 'business' ? 'Business' : 'Personal'} Table`}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={
                            savingMsgId === msg.id || !isValidMonthDay(msg.extracted.importantDate)
                          }
                          onClick={() =>
                            handleConfirmSaveNew(
                              msg.id,
                              msg.category || 'personal',
                              msg.extracted!,
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>
                            {savingMsgId === msg.id
                              ? 'Saving...'
                              : `Add Row to ${msg.category === 'business' ? 'Business' : 'Personal'} Table`}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {thinking && <div className="text-xs text-slate-500">Kee Pup is working...</div>}
          {transcribing && (
            <div className="text-xs text-teal-700 font-medium">
              Transcribing your voice note...
            </div>
          )}
        </div>

        {error && (
          <div className="mx-6 mb-3 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="p-4 border-t border-slate-200 bg-slate-50 flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-b-xl"
        >
          <button
            type="button"
            onClick={() => {
              setScannerOpen(true);
              void startLiveCamera();
            }}
            title="Take a photo of a friends or customer list"
            className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium rounded-lg border bg-white text-slate-700 border-slate-200 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Camera className="w-4 h-4 text-teal-700" />
            <span>Camera</span>
          </button>

          <button
            type="button"
            onClick={toggleRecording}
            disabled={transcribing}
            title={recording ? 'Stop recording' : 'Record voice note'}
            className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              recording
                ? 'bg-red-600 text-white border-red-600'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            {recording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-4 h-4" />}
            <span>{recording ? 'Stop' : 'Voice'}</span>
          </button>

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Add a row, update a contact, or ask a table question..."
            className="flex-1 min-w-[180px] px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
          />

          <button
            type="submit"
            disabled={!input.trim() || thinking}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </form>
      </div>

      {/* Camera & Photo List Scanner Modal */}
      {scannerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-teal-700">AI Vision Contact Scanner</p>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Snap or Upload Friends / Customer List
                </h2>
              </div>
              <button
                type="button"
                onClick={closeScannerModal}
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-950 aspect-video flex items-center justify-center relative">
                {capturedDataUrl ? (
                  <img
                    src={capturedDataUrl}
                    alt="Captured list preview"
                    className="w-full h-full object-contain"
                  />
                ) : cameraActive ? (
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="text-center p-6 space-y-2">
                    <Camera className="w-8 h-8 text-slate-400 mx-auto" />
                    <p className="text-xs text-slate-300">
                      Point your camera at a notebook, printed roster, business cards, or upload a
                      screenshot.
                    </p>
                  </div>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFileSelected}
                className="hidden"
              />

              <div className="flex flex-wrap items-center gap-2">
                {cameraActive && !capturedDataUrl && (
                  <button
                    type="button"
                    onClick={captureCameraFrame}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Take Photo</span>
                  </button>
                )}

                {(!cameraActive || capturedDataUrl) && (
                  <button
                    type="button"
                    onClick={() => void startLiveCamera()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{capturedDataUrl ? 'Retake Photo' : 'Start Camera'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-200 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>Upload / Take Picture</span>
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Optional Context Note for AI Agent
                </label>
                <input
                  type="text"
                  value={scannerHint}
                  onChange={(e) => setScannerHint(e.target.value)}
                  placeholder="e.g. These are my salon VIP customers or family birthdays"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              {cameraError && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                  {cameraError}
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={closeScannerModal}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!capturedDataUrl || scanningImage}
                onClick={() => void handleScanCapturedList()}
                className="inline-flex items-center gap-1.5 px-5 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>
                  {scanningImage ? 'Reading Contact List...' : 'Extract Contacts into Agent'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
