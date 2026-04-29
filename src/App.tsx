import { initializeApp } from 'firebase/app';
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, User, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendEmailVerification, signOut } from 'firebase/auth';
import { getFirestore, doc, setDoc, updateDoc, collection, serverTimestamp, query, where, getDocs, orderBy } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { useState, useEffect, useRef } from 'react';
import { GoogleGenAI, Type } from "@google/genai";
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogTrigger } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { Play, Loader2, Video, KeyRound, AlertTriangle, AlertCircle, LogIn, LogOut, Settings, Mail, RefreshCw } from 'lucide-react';

const app = initializeApp(firebaseConfig);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
const auth = getAuth(app);

// Simple IndexedDB wrapper for large blobs (videos)
const initDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('lumina_flow_db', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('videos')) {
        db.createObjectStore('videos', { keyPath: 'projectId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

export const saveVideoBlob = async (projectId: string, blob: Blob) => {
  const db = await initDB();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('videos', 'readwrite');
    const store = tx.objectStore('videos');
    store.put({ projectId, blob });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

const getVideoBlob = async (projectId: string): Promise<Blob | null> => {
  const db = await initDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('videos', 'readonly');
    const store = tx.objectStore('videos');
    const req = store.get(projectId);
    req.onsuccess = () => {
      resolve(req.result ? req.result.blob : null);
    };
    req.onerror = () => reject(req.error);
  });
};

interface Scene {
  id: string;
  voiceover: string;
  visualPrompt: string;
  duration: number;
  timestampHint: string;
  status: 'pending' | 'generating-audio' | 'generating-image' | 'done' | 'error';
  audioUrl?: string;
  imageUrl?: string;
  error?: string;
}

function MediaLibraryView({ user }: { user: User }) {
  const [projects, setProjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchProjects = async () => {
      try {
        const q = query(collection(getFirestore(), 'projects'), where('userId', '==', user.uid));
        const snap = await getDocs(q);
        const projs = snap.docs.map(doc => ({ id: doc.id, ...doc.data() })).sort((a: any, b: any) => {
           const timeA = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
           const timeB = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
           return timeB - timeA;
        });
        setProjects(projs);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    fetchProjects();
  }, [user.uid]);

  if (loading) return <div className="p-12 flex justify-center text-slate-400"><Loader2 className="w-6 h-6 animate-spin" /></div>;

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold tracking-tight uppercase">项目媒体库</h2>
      {projects.length === 0 ? (
        <div className="p-12 text-center border-2 border-dashed border-slate-200 text-slate-400 font-medium">还没有任何项目，请返回工作流创建第一个视频。</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {projects.map((proj) => (
             <div key={proj.id} className="border border-slate-200 p-4 bg-white flex flex-col gap-3">
               <div className="text-sm font-bold truncate">{proj.title || '未命名项目'}</div>
               <div className="text-xs text-slate-500 line-clamp-3">{proj.scriptText}</div>
               <div className="text-[10px] text-slate-400 uppercase tracking-widest mt-auto pt-2 border-t border-slate-100">
                  {proj.createdAt?.toDate ? new Date(proj.createdAt.toDate()).toLocaleString() : 'Just now'} - Status: {proj.status}
               </div>
             </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AssetLibraryView({ user }: { user: User }) {
  const [scenes, setScenes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchAssets = async () => {
      try {
        setLoading(true);
        // Getting all scenes for all projects belonging to user (Requires a composite index or just manual filter)
        // Since we don't have a direct user-scene query (if scenes don't have userId indexed), we can fetch standard
        const q = query(collection(getFirestore(), 'projects'), where('userId', '==', user.uid));
        const projSnap = await getDocs(q);
        
        let allScenes: any[] = [];
        for (const pdoc of projSnap.docs) {
           const sq = query(collection(getFirestore(), 'projects', pdoc.id, 'scenes'), where('userId', '==', user.uid));
           const sSnap = await getDocs(sq);
           allScenes = allScenes.concat(sSnap.docs.map(s => ({ id: s.id, projectId: pdoc.id, ...s.data() })));
        }
        
        // Filter out scenes that aren't done or don't have images
        const assets = allScenes.filter(s => s.imageUrl);
        setScenes(assets);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    fetchAssets();
  }, [user.uid]);

  if (loading) return <div className="p-12 flex justify-center text-slate-400"><Loader2 className="w-6 h-6 animate-spin" /></div>;

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold tracking-tight uppercase">生成的素材库</h2>
      {scenes.length === 0 ? (
        <div className="p-12 text-center border-2 border-dashed border-slate-200 text-slate-400 font-medium">尚未生成任何图像素材。</div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {scenes.map((scene) => (
             <div key={`${scene.projectId}_${scene.id}`} className="flex flex-col group relative overflow-hidden bg-slate-100 border border-slate-200 aspect-video">
                <img src={scene.imageUrl} alt="Asset" className="w-full h-full object-cover transition-transform group-hover:scale-105" />
             </div>
          ))}
        </div>
      )}
    </div>
  );
}

function pcmBase64ToWavBase64(base64: string, sampleRate: number = 24000): string {
    const pcmBinaryString = atob(base64);
    const pcmLen = pcmBinaryString.length;
    
    const wavHeader = new ArrayBuffer(44);
    const view = new DataView(wavHeader);
    
    const writeString = (view: DataView, offset: number, string: string) => {
        for (let i = 0; i < string.length; i++) {
            view.setUint8(offset + i, string.charCodeAt(i));
        }
    };
    
    writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + pcmLen, true);
    writeString(view, 8, 'WAVE');
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true); // 1 channel
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 1 * 2, true);
    view.setUint16(32, 1 * 2, true);
    view.setUint16(34, 16, true); // 16 bit
    writeString(view, 36, 'data');
    view.setUint32(40, pcmLen, true);
    
    const headerBytes = new Uint8Array(wavHeader);
    let headerString = '';
    for(let i=0; i<headerBytes.length; i++){
       headerString += String.fromCharCode(headerBytes[i]);
    }
    
    return btoa(headerString + pcmBinaryString);
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [hasKey, setHasKey] = useState<boolean>(!!process.env.GEMINI_API_KEY);
  const [projectId, setProjectId] = useState<string>('');
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authMessage, setAuthMessage] = useState('');
  const [scriptText, setScriptText] = useState("把抱怨的力气拿来搞事业，把流泪的时间用来拔剑。感情随时会走，但卡里的余额永远忠诚。做个清醒的女人，自己做自己的避风港。去搏，去赢，去主宰。");
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [workflowStatus, setWorkflowStatus] = useState<'idle' | 'splitting' | 'generating' | 'recording' | 'done' | 'error'>('idle');
  const [globalError, setGlobalError] = useState<string>('');
  const [finalVideoUrl, setFinalVideoUrl] = useState<string>('');
  const [recordingProgress, setRecordingProgress] = useState<{scene: number, total: number} | null>(null);
  
  const [currentView, setCurrentView] = useState<'workflow' | 'library' | 'assets'>('workflow');
  
  const [currentPlaybackIndex, setCurrentPlaybackIndex] = useState(-1);
  const videoRef = useRef<HTMLVideoElement>(null);

  const regenerateScene = async (index: number) => {
    const ai = getAiInstance();
    if (!ai || !projectId) return;
    
    // Set status of current scene to pending
    let targetScene = scenes[index];
    setScenes(prev => {
        const next = [...prev];
        next[index] = { ...targetScene, status: 'pending', error: '' };
        return next;
    });

    try {
       await processScene(index, targetScene, ai, projectId);
       setFinalVideoUrl(''); // Final video is now out of date
    } catch (e) {
       console.error("Regenerate failed:", e);
    }
  };

  const recompileVideo = async () => {
    if (scenes.some(s => s.status !== 'done')) {
       setGlobalError("有未完成的场景，无法合成最终视频。");
       return;
    }
    if (!globalAudioCtx.current) {
        globalAudioCtx.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    await globalAudioCtx.current.resume();
    await renderVideo(scenes, projectId);
  };

  const audioRef = useRef<HTMLAudioElement>(null);
  const globalAudioCtx = useRef<AudioContext | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, u => setUser(u));
    return unsub;
  }, []);

  const handleLogin = async () => {
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
      setIsAuthOpen(false);
    } catch (e: any) {
      setGlobalError(e.message);
    }
  };

  const handleEmailSignup = async () => {
    setAuthError('');
    setAuthMessage('');
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await sendEmailVerification(cred.user);
      setAuthMessage("验证邮件已发送！请查看您的邮箱进行验证，之后即可登录。");
    } catch (e: any) {
      setAuthError(e.message);
    }
  };

  const handleEmailLogin = async () => {
    setAuthError('');
    setAuthMessage('');
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      if (!cred.user.emailVerified) {
        setAuthError("请先验证您的邮箱后再登录。(前往邮箱点击验证链接)");
        signOut(auth);
      } else {
        setIsAuthOpen(false);
      }
    } catch (e: any) {
      setAuthError(e.message);
    }
  };

  const handleLogout = () => {
    signOut(auth);
  };

  useEffect(() => {
    // @ts-ignore
    if (window.aistudio?.hasSelectedApiKey) {
      // @ts-ignore
      window.aistudio.hasSelectedApiKey().then(setHasKey);
    } else {
      setHasKey(!!process.env.GEMINI_API_KEY);
    }
  }, []);

  const selectKey = async () => {
    // @ts-ignore
    if (window.aistudio?.openSelectKey) {
      // @ts-ignore
      await window.aistudio.openSelectKey();
      setHasKey(true);
    } else {
      setGlobalError("openSelectKey is not available. Please set GEMINI_API_KEY.");
    }
  };

  const getAiInstance = () => {
    // Automatically uses the selected key injected into GEMINI_API_KEY
    return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  };

  const startWorkflow = async () => {
    if (!user) {
      setGlobalError("流程需要保存数据，请先登录账号。");
      setIsAuthOpen(true);
      return;
    }
    if (!hasKey) {
      setGlobalError("请先在设置中配置所需的 API 密钥。");
      setIsSettingsOpen(true);
      return;
    }
    setGlobalError("");
    setScenes([]);
    setWorkflowStatus('splitting');

    if (!globalAudioCtx.current) {
        globalAudioCtx.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    await globalAudioCtx.current.resume();

    const ai = getAiInstance();

    try {
      // Create Firebase Project Document First
      const newProjectId = `proj_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      setProjectId(newProjectId);

      await setDoc(doc(db, "projects", newProjectId), {
        userId: user.uid,
        scriptText,
        status: 'splitting',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Step 1: Split script into scenes
      const response = await ai.models.generateContent({
        model: "gemini-3.1-pro-preview",
        contents: `将以下广告剧本拆分为不同的场景，确定对应时长和单幅画面的视觉提示词，并将时间标清楚。对于每个场景，提供配音文本（所说的话）和图片生成模型的详细单幅视觉提示词（所看到的画面）。视觉提示词需简洁，但要高度描述动作、背景和光照。所有输出的文本，包括场景描述、配音和视觉提示词(visualPrompt)，必须完全使用中文。必须明确标注画面的时间戳(例如: "00:00 - 00:05")和持续时长（单位秒）。\n\n剧本:\n${scriptText}`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING, description: "A unique short id like 'scene_1'" },
                voiceover: { type: Type.STRING, description: "The spoken words for this scene." },
                visualPrompt: { type: Type.STRING, description: "A highly descriptive single frame visual prompt for video generation." },
                duration: { type: Type.NUMBER, description: "Duration of the scene in seconds (e.g. 5)." },
                timestampHint: { type: Type.STRING, description: "Timestamp for the scene (e.g. '00:00 - 00:05')." }
              },
              required: ["id", "voiceover", "visualPrompt", "duration", "timestampHint"]
            }
          }
        }
      });

      const jsonStr = response.text || "[]";
      let parsedScenes: any[] = [];
      try {
        parsedScenes = JSON.parse(jsonStr);
      } catch (e) {
        console.error("Failed to parse scenes JSON", jsonStr);
        throw new Error("Failed to parse the script into scenes.");
      }
      
      let projectTitle = "未命名项目";
      try {
        const titleResponse = await ai.models.generateContent({
           model: "gemini-3.1-pro-preview",
           contents: `请根据以下剧本总结一个非常简短的项目名称（最多10个字）：\n${scriptText}`
        });
        projectTitle = titleResponse.text?.trim() || "未命名项目";
      } catch(err) {}

      await updateDoc(doc(db, "projects", newProjectId), {
        title: projectTitle,
        status: 'generating',
        updatedAt: serverTimestamp(),
      });

      const initializedScenes: Scene[] = parsedScenes.map(s => ({
        ...s,
        status: 'pending'
      }));

      setScenes(initializedScenes);
      setWorkflowStatus('generating');
      setFinalVideoUrl("");

      // Initialize all scene docs in Firebase
      for (let i = 0; i < initializedScenes.length; i++) {
         const sceneDocId = `scene_${i}`;
         await setDoc(doc(db, "projects", newProjectId, "scenes", sceneDocId), {
            projectId: newProjectId,
            userId: user.uid,
            index: i,
            voiceover: initializedScenes[i].voiceover || "",
            visualPrompt: initializedScenes[i].visualPrompt || "",
            duration: Number(initializedScenes[i].duration) || 5,
            status: 'pending',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
         });
      }

      // Step 2: Generate Audio & Image for each scene sequentially
      let finalScenes: Scene[] = [];
      for (let i = 0; i < initializedScenes.length; i++) {
        const comp = await processScene(i, initializedScenes[i], ai, newProjectId);
        finalScenes.push(comp);
      }

      await updateDoc(doc(db, "projects", newProjectId), {
        status: 'recording',
        updatedAt: serverTimestamp(),
      });

      // Step 3: Record local video from generated images + audio
      await renderVideo(finalScenes, newProjectId);
      
      await updateDoc(doc(db, "projects", newProjectId), {
        status: 'done',
        updatedAt: serverTimestamp(),
      });

    } catch (error: any) {
      console.error(error);
      let errorString = error?.message || (typeof error === 'string' ? error : JSON.stringify(error));
      
      if (errorString && (errorString.includes('429') || errorString.includes('quota') || errorString.includes('RESOURCE_EXHAUSTED'))) {
         errorString = "API 调用配额已耗尽 (429)。由于当前使用的是免费计划的 Gemini API，请求频率受限。请稍后再试，或在上方“设置”中配置您自己的 API 密钥。";
      } else if (errorString && (errorString.includes('500') || errorString.includes('503') || errorString.includes('Rpc failed') || errorString.includes('xhr error'))) {
         errorString = "AI 服务端点连接不稳定或内部错误 (500/503)，请稍后重试。";
      }

      setGlobalError(errorString);
      setWorkflowStatus('error');
    }
  };

  const processScene = async (index: number, scene: Scene, ai: GoogleGenAI, projId: string): Promise<Scene> => {
    let currentScene = { ...scene };
    const updateScene = async (updates: Partial<Scene>) => {
      currentScene = { ...currentScene, ...updates };
      setScenes(prev => {
        const next = [...prev];
        next[index] = currentScene;
        return next;
      });
      try {
        const sceneDocRef = doc(db, "projects", projId, "scenes", `scene_${index}`);
        const firestoreUpdates: any = {
           status: currentScene.status,
           updatedAt: serverTimestamp()
        };
        if (updates.error) firestoreUpdates.error = updates.error;
        if (updates.voiceover) firestoreUpdates.voiceover = updates.voiceover;
        if (updates.visualPrompt) firestoreUpdates.visualPrompt = updates.visualPrompt;
        if (updates.duration) firestoreUpdates.duration = updates.duration;
        if (updates.imageUrl) firestoreUpdates.imageUrl = updates.imageUrl;
        if (updates.audioUrl) firestoreUpdates.audioUrl = updates.audioUrl;
        
        await updateDoc(sceneDocRef, firestoreUpdates);
      } catch (e) {
        console.error("Firestore update failed for scene", index, e);
      }
    };

    try {
      // Audio Generation
      await updateScene({ status: 'generating-audio' });
      const audioResponse = await ai.models.generateContent({
        model: "gemini-3.1-flash-tts-preview",
        contents: [{ parts: [{ text: currentScene.voiceover }] }],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
        },
      });

      const inlineData = audioResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      if (inlineData?.data) {
        let base64Data = inlineData.data;
        let finalMimeType = 'audio/wav';
        
        const tryDecode = async (b64: string, mime: string) => {
            const url = `data:${mime};base64,${b64}`;
            const res = await fetch(url);
            const buf = await res.arrayBuffer();
            const tempCtx = globalAudioCtx.current || new (window.AudioContext || (window as any).webkitAudioContext)();
            return new Promise((resolve, reject) => {
                const p = tempCtx.decodeAudioData(buf, resolve, reject);
                if (p && p.catch) p.catch(reject);
            });
        };
        
        try {
            // Try decoding natively first (incase the API now returns proper MP3/WAV)
            await tryDecode(base64Data, 'audio/mp3'); 
            if (base64Data.startsWith('SUQz') || base64Data.startsWith('//')) finalMimeType = 'audio/mp3';
        } catch (err1) {
            console.log("Direct audio decode failed, trying to wrap as PCM 24000Hz WAV...");
            try {
                const wavData = pcmBase64ToWavBase64(base64Data, 24000);
                await tryDecode(wavData, 'audio/wav');
                base64Data = wavData;
                finalMimeType = 'audio/wav';
            } catch (err2) {
                console.error("Both direct decode and PCM decode failed", err1, err2);
                throw new Error("Unable to decode audio data from Gemini TTS.");
            }
        }
        
        const audioUrl = `data:${finalMimeType};base64,${base64Data}`;
        await updateScene({ audioUrl });
      } else {
        throw new Error("No audio data returned");
      }

      // Image Generation
      await updateScene({ status: 'generating-image' });
      let imageResponse = null;
      let lastError = null;
      let base64Image = '';
      
      // Retry up to 3 times for image generation
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            imageResponse = await ai.models.generateContent({
              model: 'gemini-2.5-flash-image',
              contents: [{ parts: [{ text: "（仅生成画面特征，无文字要求）" + currentScene.visualPrompt }] }],
              config: {
                // @ts-ignore
                imageConfig: {
                  aspectRatio: "16:9"
                }
              }
            });
            
            if (imageResponse && imageResponse.candidates && imageResponse.candidates[0].content.parts) {
               for (const part of imageResponse.candidates[0].content.parts) {
                  if (part.inlineData && part.inlineData.data) {
                     base64Image = part.inlineData.data;
                     break;
                  }
               }
            }
            
            if (base64Image) {
                break; // Success
            } else {
                throw new Error("No image data returned from Gemini. Model text response: " + imageResponse.text);
            }
        } catch (e: any) {
            lastError = e;
            const errStr = String(typeof e === 'object' ? JSON.stringify(e) : e);
            console.warn(`Image generation attempt ${attempt} failed:`, errStr);
            if (attempt < 3) {
                // Wait longer if quoting error
                let delay = attempt * 4000;
                if (errStr.includes('429') || errStr.includes('quota') || errStr.includes('RESOURCE_EXHAUSTED')) {
                    delay = 10000; // wait 10 seconds before retry
                }
                await new Promise(r => setTimeout(r, delay));
            }
        }
      }
      
      if (!base64Image) {
          throw lastError || new Error("Image generation failed after retries.");
      }

      const imageUrl = `data:image/jpeg;base64,${base64Image}`;
      await updateScene({ status: 'done', imageUrl: imageUrl });
      return currentScene;

    } catch (err: any) {
      console.error(`Scene ${index} failed:`, err);
      let errorString = typeof err === 'string' ? err : (err?.message || err?.error?.message || JSON.stringify(err));
      
      if (errorString && (errorString.includes('429') || errorString.includes('quota') || errorString.includes('RESOURCE_EXHAUSTED'))) {
         errorString = "API 调用配额已耗尽 (429)。请在顶部设置中配置您自己的 Gemini API 密钥，由于目前使用共享平台通道容易触碰频率限制，请稍后再试。";
      } else if (errorString && (errorString.includes('500') || errorString.includes('503') || errorString.includes('Rpc failed') || errorString.includes('xhr error'))) {
         errorString = "AI 服务端点连接不稳定或内部错误 (500/503)，请清理缓存或稍后重试。";
      }
      
      await updateScene({ status: 'error', error: errorString });
      throw new Error(errorString); 
    }
  };

  const renderVideo = async (completedScenes: Scene[], activeProjectId: string) => {
    setWorkflowStatus('recording');
    setRecordingProgress({ scene: 0, total: completedScenes.length });
    
    try {
        const canvas = document.createElement('canvas');
        canvas.width = 1280;
        canvas.height = 720;
        const ctx = canvas.getContext('2d')!;
        
        ctx.fillStyle = 'black';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        
        // @ts-ignore
        if (!canvas.captureStream) {
           throw new Error("此浏览器不支持 Canvas 录制 (captureStream)。请尝试使用 Chrome 浏览器。");
        }
        
        // @ts-ignore
        const stream = canvas.captureStream(60); // 60 fps
        const audioCtx = globalAudioCtx.current || new (window.AudioContext || (window as any).webkitAudioContext)();
        if (audioCtx.state === 'suspended') {
            await audioCtx.resume().catch(() => console.log('AudioContext resume failed'));
        }
        const dest = audioCtx.createMediaStreamDestination();
        
        const combinedStream = new MediaStream([
            ...stream.getVideoTracks(),
            ...dest.stream.getAudioTracks()
        ]);
        
        const options = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? { mimeType: 'video/webm;codecs=vp9' } : 
                        MediaRecorder.isTypeSupported('video/webm') ? { mimeType: 'video/webm' } : 
                        MediaRecorder.isTypeSupported('video/mp4') ? { mimeType: 'video/mp4' } : undefined;
        
        const recorder = new MediaRecorder(combinedStream, options);
        const chunks: Blob[] = [];
        recorder.ondataavailable = e => {
            if (e.data && e.data.size > 0) chunks.push(e.data);
        };
        
        let recordingDone = new Promise<void>(resolve => {
            recorder.onstop = () => resolve();
        });
        
        recorder.start();
        
        for (let i = 0; i < completedScenes.length; i++) {
            const scene = completedScenes[i];
            if (!scene.imageUrl || !scene.audioUrl) continue;
            setRecordingProgress({ scene: i + 1, total: completedScenes.length });
            
            const img = new Image();
            // Don't use crossOrigin anonymous for data URIs because it will trigger CORS errors in some browsers
            if (!scene.imageUrl.startsWith("data:")) {
               img.crossOrigin = "anonymous";
            }
            img.src = scene.imageUrl;
            await new Promise((r, reject) => { 
                 img.onload = r; 
                 img.onerror = () => reject(new Error("Image failed to load")); 
            });
            
            let audioArrayBuffer: ArrayBuffer;
            if (scene.audioUrl.startsWith('data:')) {
                const base64Part = scene.audioUrl.split(',')[1];
                const binaryStr = atob(base64Part);
                const len = binaryStr.length;
                const bytes = new Uint8Array(len);
                for (let j = 0; j < len; j++) bytes[j] = binaryStr.charCodeAt(j);
                audioArrayBuffer = bytes.buffer;
            } else {
                const audioResp = await fetch(scene.audioUrl);
                audioArrayBuffer = await audioResp.arrayBuffer();
            }
            const audioBuffer = await audioCtx.decodeAudioData(audioArrayBuffer);
            
            const sourceNode = audioCtx.createBufferSource();
            sourceNode.buffer = audioBuffer;
            sourceNode.connect(dest);
            // Don't connect to audioCtx.destination so it records silently in the background
            
            let durationMs = (scene.duration || 5) * 1000;
            if (audioBuffer.duration) {
                durationMs = audioBuffer.duration * 1000;
            }
            
            sourceNode.start(0);
            
            const startTime = performance.now();
            
            const zoomIn = Math.random() > 0.5;
            const endScale = zoomIn ? 1.15 + Math.random() * 0.15 : 1.0;
            const actualStartScale = zoomIn ? 1.0 : 1.15 + Math.random() * 0.15;
            
            const panRange = 60;
            const startX = (Math.random() - 0.5) * panRange;
            const startY = (Math.random() - 0.5) * panRange;
            const endX = (Math.random() - 0.5) * panRange;
            const endY = (Math.random() - 0.5) * panRange;
            
            await new Promise<void>(resolve => {
                const render = (now: number) => {
                    const elapsed = now - startTime;
                    const progress = Math.min(elapsed / durationMs, 1.0);
                    
                    const easeProgress = progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;
                    
                    const scale = actualStartScale + (endScale - actualStartScale) * easeProgress;
                    const dx = startX + (endX - startX) * easeProgress;
                    const dy = startY + (endY - startY) * easeProgress;
                    
                    ctx.fillStyle = 'black';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    
                    const imgAspect = img.width / img.height;
                    const canvasAspect = canvas.width / canvas.height;
                    let drawW = canvas.width;
                    let drawH = canvas.height;
                    if (imgAspect > canvasAspect) {
                        drawW = canvas.height * imgAspect;
                    } else {
                        drawH = canvas.width / imgAspect;
                    }
                    
                    ctx.save();
                    ctx.translate(canvas.width / 2, canvas.height / 2);
                    ctx.scale(scale, scale);
                    ctx.translate(-canvas.width / 2 + dx, -canvas.height / 2 + dy);
                    ctx.drawImage(img, (canvas.width - drawW) / 2, (canvas.height - drawH) / 2, drawW, drawH);
                    ctx.restore();
                    
                    if (progress < 1.0) {
                        if (document.visibilityState === 'hidden') {
                            setTimeout(() => render(performance.now()), 16);
                        } else {
                            requestAnimationFrame(render);
                        }
                    } else {
                        resolve();
                    }
                };
                if (document.visibilityState === 'hidden') {
                    setTimeout(() => render(performance.now()), 16);
                } else {
                    requestAnimationFrame(render);
                }
            });
            
            sourceNode.stop();
        }
        
        recorder.stop();
        await recordingDone;
        
        const finalMimeType = options?.mimeType?.split(';')[0] || 'video/webm';
        let typeOption = finalMimeType;
        if (chunks.length > 0 && chunks[0].type) {
            typeOption = chunks[0].type;
        }
        const finalBlob = new Blob(chunks, { type: typeOption });
        const finalUrl = URL.createObjectURL(finalBlob);
        setFinalVideoUrl(finalUrl);
        setWorkflowStatus('done');
        
        if (activeProjectId) {
            try {
                await saveVideoBlob(activeProjectId, finalBlob);
            } catch (e) {
                console.error("Failed to save video to IndexedDB", e);
            }
        }
        
        // Auto-download the video when generation succeeds completely
        try {
             const a = document.createElement('a');
             a.href = finalUrl;
             a.download = `lumina_flow_video_${Date.now()}.` + (typeOption.includes('mp4') ? 'mp4' : 'webm');
             document.body.appendChild(a);
             a.click();
             document.body.removeChild(a);
        } catch (autoDL_err) {
             console.error('Auto download failed', autoDL_err);
        }
 
    } catch (e: any) {
        console.error("Rendering failed", e);
        setGlobalError("录制剪辑失败: " + (e?.message || e?.name || String(e)));
        setWorkflowStatus('error');
    }
  };

  const playAll = async () => {
    if (scenes.length === 0 || scenes.some(s => s.status !== 'done')) return;
    setCurrentPlaybackIndex(0);
  };

  useEffect(() => {
    if (currentPlaybackIndex >= 0 && currentPlaybackIndex < scenes.length) {
      if (videoRef.current && finalVideoUrl) {
         videoRef.current.src = finalVideoUrl;
         videoRef.current.play().catch(e => console.error("Playback error", e));
         
         videoRef.current.onended = () => {
             setCurrentPlaybackIndex(-1); // End playback
         };
      }
    }
  }, [currentPlaybackIndex, finalVideoUrl, scenes.length]);

  
  const isGenerating = workflowStatus === 'splitting' || workflowStatus === 'generating' || workflowStatus === 'recording';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans flex flex-col overflow-x-hidden">
      {/* Settings Modal */}
      <Dialog open={isSettingsOpen} onOpenChange={setIsSettingsOpen}>
        <DialogContent className="sm:max-w-[425px] rounded-none">
          <DialogHeader>
            <DialogTitle className="text-xs uppercase tracking-widest text-slate-500 font-bold flex items-center gap-2">
              <Settings className="w-4 h-4" /> 全局设置
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              配置 AI 工作流所需的 API 密钥。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
             <div>
                <Label className="text-xs font-semibold text-slate-500 uppercase tracking-widest mb-2 block">Google Gemini API</Label>
                {!hasKey ? (
                  <Button onClick={selectKey} variant="outline" className="w-full justify-start text-xs rounded-sm">
                     从 AI Studio 选择 Gemini 密钥
                  </Button>
                ) : (
                  <div className="text-xs text-emerald-600 font-semibold flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-500"></span> 已配置 Gemini API 密钥
                  </div>
                )}
             </div>
          </div>
          <div className="flex justify-end">
            <Button onClick={() => setIsSettingsOpen(false)} className="bg-slate-900 text-white rounded-sm text-xs font-bold uppercase tracking-widest">
              完成
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Auth Modal */}
      <Dialog open={isAuthOpen} onOpenChange={setIsAuthOpen}>
        <DialogContent className="sm:max-w-[400px] rounded-none">
          <DialogHeader>
            <DialogTitle className="text-xs uppercase tracking-widest text-slate-500 font-bold">用户登录</DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              请登录以保存您的生成内容和剧本。(在 Firebase 控制台中需要开启相应的登录方式)
            </DialogDescription>
          </DialogHeader>
          <Tabs defaultValue="email" className="w-full">
            <TabsList className="grid w-full grid-cols-2 rounded-none mb-4">
              <TabsTrigger value="email" className="text-xs uppercase tracking-widest rounded-none">邮箱登录</TabsTrigger>
              <TabsTrigger value="google" className="text-xs uppercase tracking-widest rounded-none">第三方</TabsTrigger>
            </TabsList>
            <TabsContent value="email" className="space-y-4">
              {authError && (
                 <div className="flex items-start gap-2 p-2 bg-red-50 border border-red-200 text-red-600 rounded-sm text-xs">
                     <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                     <p>{authError}</p>
                 </div>
              )}
              {authMessage && (
                 <div className="flex items-start gap-2 p-2 bg-emerald-50 border border-emerald-200 text-emerald-600 rounded-sm text-xs">
                     <Mail className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                     <p>{authMessage}</p>
                 </div>
              )}
              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-widest text-slate-500">邮箱</Label>
                <Input type="email" value={email} onChange={e => setEmail(e.target.value)} className="h-8 text-xs rounded-sm" />
              </div>
              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-widest text-slate-500">密码</Label>
                <Input type="password" value={password} onChange={e => setPassword(e.target.value)} className="h-8 text-xs rounded-sm" />
              </div>
              <div className="flex gap-2 mt-4">
                <Button onClick={handleEmailLogin} className="flex-1 bg-slate-900 text-white rounded-sm text-xs font-bold uppercase tracking-widest">登录</Button>
                <Button onClick={handleEmailSignup} variant="outline" className="flex-1 rounded-sm text-xs font-bold uppercase tracking-widest">注册 (需验证)</Button>
              </div>
            </TabsContent>
            <TabsContent value="google" className="flex justify-center py-4">
              <Button onClick={handleLogin} variant="outline" className="w-full rounded-sm text-xs font-bold uppercase tracking-widest">
                 <LogIn className="w-4 h-4 mr-2" /> Google 登录
              </Button>
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>

      {/* Header Section */}
      <header className="h-16 border-b border-slate-200 bg-white flex items-center justify-between px-6 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-blue-600 rounded-sm flex items-center justify-center text-white font-bold">V</div>
          <h1 className="text-lg font-semibold tracking-tight uppercase hidden sm:block">Lumina.Flow <span className="text-slate-400 font-normal">/ AI 视频引擎</span></h1>
        </div>
        <div className="flex items-center gap-6">
          <div className="hidden md:flex gap-4 text-xs font-medium uppercase tracking-widest text-slate-500">
            <button onClick={() => setCurrentView('workflow')} className={`${currentView === 'workflow' ? 'text-blue-600 border-b-2 border-blue-600' : 'hover:text-slate-900 transition-colors'} uppercase tracking-widest outline-none pb-1`}>工作流</button>
            <button onClick={() => setCurrentView('library')} className={`${currentView === 'library' ? 'text-blue-600 border-b-2 border-blue-600' : 'hover:text-slate-900 transition-colors'} uppercase tracking-widest outline-none pb-1`}>媒体库</button>
            <button onClick={() => setCurrentView('assets')} className={`${currentView === 'assets' ? 'text-blue-600 border-b-2 border-blue-600' : 'hover:text-slate-900 transition-colors'} uppercase tracking-widest outline-none pb-1`}>素材库</button>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="icon" className="w-8 h-8 rounded-sm" onClick={() => setIsSettingsOpen(true)}>
              <Settings className="w-4 h-4 text-slate-600" />
            </Button>
            {!user ? (
              <Button size="sm" className="hidden sm:flex text-xs font-bold uppercase tracking-widest rounded-sm bg-slate-900 text-white" onClick={() => setIsAuthOpen(true)}>
                登录
              </Button>
            ) : (
              <Button variant="outline" size="sm" className="hidden sm:flex text-[10px] font-bold tracking-widest rounded-sm" onClick={handleLogout}>
                <LogOut className="w-3 h-3 mr-2" /> 退出
              </Button>
            )}
          </div>
        </div>
      </header>
      
      <main className="flex-1 p-6 md:p-8 flex flex-col">
        <div className="max-w-7xl mx-auto w-full space-y-6 md:space-y-8">
        
        <header className="space-y-2 hidden">
          <h1 className="text-3xl font-semibold tracking-tight">AI 视频工作流</h1>
          <p className="text-zinc-400">将您的剧本转化为制作精良的视频商业广告。</p>
        </header>

        {globalError && (
            <div className="flex items-start gap-2 p-4 bg-red-50 border border-red-200 text-red-600 rounded-none shrink-0">
                <AlertCircle className="w-5 h-5 mt-0.5 shrink-0" />
                <div className="space-y-1">
                  <h3 className="font-bold text-[10px] uppercase tracking-widest">工作流错误</h3>
                  <p className="text-sm">{globalError}</p>
                  {globalError.includes("Entity not found") && (
                     <Button variant="outline" size="sm" onClick={selectKey} className="mt-2 text-xs font-bold uppercase tracking-widest rounded-sm">
                        重新选择 API 密钥
                     </Button>
                  )}
                </div>
            </div>
        )}

        {currentView === 'library' && (
           user ? <MediaLibraryView user={user} /> : <div className="p-12 text-center text-slate-400">请先登录以查看媒体库</div>
        )}
        
        {currentView === 'assets' && (
           user ? <AssetLibraryView user={user} /> : <div className="p-12 text-center text-slate-400">请先登录以查看素材</div>
        )}

        {currentView === 'workflow' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          
          <div className="lg:col-span-4 flex flex-col gap-6">
            <Card className="bg-white border text-slate-900 border-slate-200 shadow-none rounded-none flex flex-col flex-1">
              <CardHeader className="pb-4">
                <div className="flex items-center justify-between mb-4">
                  <span className="text-[10px] font-bold text-blue-600 bg-blue-50 px-2 py-1 rounded-sm uppercase tracking-tighter">步骤 01</span>
                  <CardTitle className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest">剧本 & 配音</CardTitle>
                </div>
                <CardDescription className="text-slate-500 text-xs">
                  编写您的叙事内容与视觉提示。我们的 AI 自动将其拆分为逻辑视频场景。
                </CardDescription>
              </CardHeader>
              <CardContent className="flex-1">
                <Textarea 
                  value={scriptText}
                  onChange={(e) => setScriptText(e.target.value)}
                  className="min-h-[250px] bg-slate-50 border border-slate-100 text-sm leading-relaxed text-slate-600 italic resize-none rounded-none focus-visible:ring-blue-600 shadow-none"
                  disabled={isGenerating || currentPlaybackIndex !== -1}
                />
              </CardContent>
              <CardFooter className="pt-0">
                <Button 
                  onClick={startWorkflow} 
                  disabled={isGenerating || currentPlaybackIndex !== -1 || !scriptText.trim()}
                  className="w-full py-6 bg-slate-900 text-white text-xs font-bold uppercase tracking-widest rounded-sm hover:bg-slate-800"
                >
                  {isGenerating ? (
                    <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> 处理中...</>
                  ) : (
                    <><Play className="mr-2 h-4 w-4" /> 开始生成</>
                  )}
                </Button>
              </CardFooter>
            </Card>

            {(workflowStatus === 'done' && finalVideoUrl && scenes.length > 0 && !scenes.some(s => s.status === 'error')) && (
               <Card className="bg-slate-900 border border-slate-800 text-white shadow-none rounded-none overflow-hidden flex flex-col">
                  <div className="p-4 border-b border-slate-800 flex justify-between items-center">
                     <div className="flex items-center gap-2">
                       <span className="text-[10px] font-bold text-blue-400 bg-blue-900/30 px-2 py-1 rounded-sm uppercase tracking-tighter">预览</span>
                       <h3 className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest flex items-center gap-2">
                          最终成片
                       </h3>
                     </div>
                     <div className="flex items-center gap-2">
                         <a 
                           href={finalVideoUrl} 
                           download="lumina_flow_video.webm" 
                           className="text-[10px] font-bold uppercase tracking-widest text-blue-400 hover:text-white transition-colors"
                         >
                           下载视频
                         </a>
                         <Button 
                            size="sm" 
                            onClick={playAll} 
                            disabled={currentPlaybackIndex !== -1}
                            className="bg-white/5 hover:bg-white text-white hover:text-slate-900 border border-white/10 text-[10px] uppercase font-bold tracking-widest rounded-sm"
                         >
                            <Play className="w-3 h-3 mr-1" /> {currentPlaybackIndex !== -1 ? "播放中..." : "播放成片"}
                         </Button>
                         <Button 
                            size="sm" 
                            onClick={recompileVideo} 
                            disabled={currentPlaybackIndex !== -1}
                            className="bg-blue-600 hover:bg-blue-700 text-white border border-transparent text-[10px] uppercase font-bold tracking-widest rounded-sm"
                         >
                            <RefreshCw className="w-3 h-3 mr-1" /> 重新合成影片
                         </Button>
                     </div>
                  </div>
                  <div className="aspect-video bg-slate-800 relative flex items-center justify-center border-b border-slate-700">
                     {currentPlaybackIndex === -1 ? (
                        <div className="text-slate-500 w-full h-full">
                           <video src={finalVideoUrl} className="w-full h-full object-contain" controls /> 
                        </div>
                     ) : (
                        <>
                           <video 
                             ref={videoRef} 
                             className="w-full h-full object-cover" 
                             playsInline
                           />
                        </>
                     )}
                  </div>
               </Card>
            )}

          </div>

          <div className="lg:col-span-8 space-y-6">
            
            {scenes.length === 0 && (workflowStatus === 'idle' || workflowStatus === 'splitting' || workflowStatus === 'error') && (
               <div className="h-full min-h-[300px] bg-white border border-slate-200 flex flex-col">
                 <div className="px-6 py-4 flex items-center justify-between mb-4">
                   <span className="text-[10px] font-bold text-blue-600 bg-blue-50 px-2 py-1 rounded-sm uppercase tracking-tighter">步骤 02</span>
                   <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest">场景生成</span>
                 </div>
                 <div className="flex-1 border-t border-slate-100 border-dashed rounded-none flex flex-col items-center justify-center text-slate-400 text-center m-6 mt-0">
                    {workflowStatus === 'splitting' ? (
                       <>
                         <Loader2 className="w-8 h-8 animate-spin text-blue-500 mb-4" />
                         <p className="text-xs uppercase tracking-widest font-bold text-slate-400 mb-2">正在分析并拆分剧本...</p>
                       </>
                    ) : workflowStatus === 'error' ? (
                       <>
                         <AlertCircle className="w-8 h-8 text-red-500 mb-4 opacity-70" />
                         <p className="text-xs uppercase tracking-widest font-bold text-red-400 mb-2">处理失败，请重试</p>
                       </>
                    ) : (
                       <>
                         <Video className="w-8 h-8 mb-4 opacity-50 text-slate-300" />
                         <p className="text-xs uppercase tracking-widest font-semibold max-w-[200px]">生成后内容场景将显示在此处。</p>
                       </>
                    )}
                 </div>
               </div>
            )}

            {workflowStatus === 'recording' && (
                <div className="h-full min-h-[300px] bg-white border border-slate-200 flex flex-col">
                  <div className="px-6 py-4 flex items-center justify-between mb-4">
                    <span className="text-[10px] font-bold text-blue-600 bg-blue-50 px-2 py-1 rounded-sm uppercase tracking-tighter">步骤 03</span>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest">自动剪辑</span>
                  </div>
                  <div className="flex-1 flex flex-col items-center justify-center text-slate-500 m-6 mt-0 border border-slate-100 bg-slate-50 px-6">
                      <Loader2 className="w-8 h-8 animate-spin text-blue-500 mb-4" />
                      <p className="text-xs uppercase tracking-widest font-bold text-slate-400 mb-2">正在剪辑视频与处理运镜特效...</p>
                      <div className="w-full max-w-[250px] space-y-2">
                         <Progress value={recordingProgress ? Math.round((recordingProgress.scene / recordingProgress.total) * 100) : 0} />
                         <p className="text-[10px] text-center text-slate-400">渲染进度: {recordingProgress ? `${recordingProgress.scene}/${recordingProgress.total}` : ''}</p>
                      </div>
                  </div>
                </div>
            )}

            {(scenes.length > 0) && (
              <div className="bg-white border border-slate-200 p-6 flex flex-col flex-1">
                <div className="flex items-center justify-between mb-6">
                  <span className="text-[10px] font-bold text-blue-600 bg-blue-50 px-2 py-1 rounded-sm uppercase tracking-tighter">步骤 02</span>
                  <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest">场景生成</span>
                </div>
                
                <div className="space-y-4">
                  {scenes.map((scene, i) => (
                    <div key={scene.id} className={`border border-slate-200 p-4 transition-colors ${currentPlaybackIndex === i ? 'ring-2 ring-blue-500 bg-blue-50/10' : 'bg-slate-50/50'}`}>
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                         {/* Texts */}
                         <div className="md:col-span-7 flex flex-col">
                            <div>
                               <div className="mb-2 flex items-center justify-between">
                                 <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">场景 {String(i + 1).padStart(2, '0')}</span>
                                 <div className="flex gap-2">
                                   <span className="text-[9px] font-bold text-slate-500 uppercase tracking-widest bg-slate-200 px-1.5 py-0.5 rounded-sm">{scene.timestampHint || '00:00'}</span>
                                   <span className="text-[9px] font-bold text-slate-500 uppercase tracking-widest bg-slate-200 px-1.5 py-0.5 rounded-sm">{scene.duration || 5}s</span>
                                 </div>
                               </div>
                               <p className="text-sm font-medium mb-3 text-slate-700">{scene.visualPrompt}</p>
                            </div>
                            <div className="mt-auto pt-3 border-t border-slate-200">
                               <p className="text-[11px] leading-relaxed italic text-slate-500"><span className="font-semibold text-slate-400 uppercase tracking-widest mr-2 not-italic text-[9px]">配音:</span>"{scene.voiceover}"</p>
                            </div>
                         </div>
      
                         {/* Media Previews */}
                         <div className="md:col-span-5 flex flex-col justify-center gap-3">
                           {/* Status / Video */}
                           <div className="aspect-video w-full bg-slate-100 overflow-hidden relative border border-slate-200 flex flex-col items-center justify-center">
                              {scene.status === 'done' && scene.imageUrl ? (
                                 <>
                                    <img src={scene.imageUrl} alt="Scene" className="w-full h-full object-cover" />
                                    <div className="absolute bottom-2 right-2 flex gap-2">
                                       <Button 
                                          size="sm"
                                          variant="secondary"
                                          className="h-7 text-[10px] font-bold uppercase tracking-widest rounded-sm bg-black/60 text-white hover:bg-black/80 border-none backdrop-blur-sm"
                                          onClick={() => regenerateScene(i)}
                                          disabled={isGenerating}
                                       >
                                          <RefreshCw className="w-3 h-3 mr-1" /> 重新生成
                                       </Button>
                                    </div>
                                 </>
                              ) : scene.status === 'error' ? (
                                 <div className="text-red-500 flex flex-col items-center p-2 text-center w-full h-full justify-center">
                                    <AlertCircle className="w-6 h-6 mb-1" />
                                    <span className="text-[10px] font-bold uppercase tracking-widest">失败</span>
                                    {scene.error && <span className="text-[9px] mt-1 opacity-80 line-clamp-3 text-red-400 font-medium px-4">{scene.error}</span>}
                                    <Button 
                                       size="sm"
                                       className="mt-3 h-7 text-[10px] font-bold uppercase tracking-widest rounded-sm bg-red-600 text-white hover:bg-red-700 border-none"
                                       onClick={() => regenerateScene(i)}
                                       disabled={isGenerating}
                                    >
                                       <RefreshCw className="w-3 h-3 mr-1" /> 重试
                                    </Button>
                                 </div>
                              ) : scene.status !== 'pending' ? (
                                  <div className="flex flex-col items-center text-slate-400 space-y-2 p-4 text-center">
                                      <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
                                      <div className="text-[9px] font-bold uppercase tracking-widest text-slate-400">
                                         {scene.status === 'generating-audio' && "正在生成配音..."}
                                         {scene.status === 'generating-image' && "正在生成图片..."}
                                      </div>
                                  </div>
                              ) : (
                                 <div className="text-slate-400 text-[9px] font-bold uppercase tracking-widest">已在队列排期</div>
                              )}
                           </div>
      
                           {/* Audio Player Preview (if done) */}
                           {scene.audioUrl && scene.status === 'done' && (
                              <audio src={scene.audioUrl} controls className="w-full h-7 opacity-75 grayscale hover:grayscale-0 transition-all" />
                           )}
                         </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

          </div>
        </div>
        )}
        </div>
      </main>
      
      {/* Bottom Bar Info */}
      <footer className="h-10 border-t border-slate-200 bg-white flex items-center px-8 justify-between shrink-0 mt-auto">
        <div className="flex gap-6 items-center text-[9px] uppercase tracking-widest text-slate-400 font-bold">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> 系统就绪
          </div>
        </div>
        <div className="text-[9px] text-slate-300 font-mono">
          会话 ID: AI_WORKFLOW_{new Date().getFullYear()}
        </div>
      </footer>
    </div>
  );
}

