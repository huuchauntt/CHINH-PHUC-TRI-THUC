import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import Webcam from 'react-webcam';
import jsQR from 'jsqr';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowLeft, Camera, CheckCircle2, XCircle, Users, ChevronRight, Save, Smartphone, Monitor } from 'lucide-react';
import { api } from '../services/api';
import { Session, Quiz, Question, Class } from '../types';
import { getDirectMediaUrl } from '../lib/utils';
import { useAuth } from '../App';

export default function PaperMode() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const { search } = useLocation();
  const isScannerOnly = new URLSearchParams(search).get('scanner') === 'true';
  const { user, loading } = useAuth();
  
  const [session, setSession] = useState<Session | null>(null);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState(0);
  const [isScanning, setIsScanning] = useState<boolean>(isScannerOnly || true); // Always scan if scanner only
  const [showConnectPhone, setShowConnectPhone] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!loading && !user && !isScannerOnly) {
        alert('Vui lòng đăng nhập bằng tài khoản giáo viên để sử dụng tính năng này!');
        navigate('/');
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [user, loading, navigate, isScannerOnly]);
  
  // Map of studentId -> answer (A, B, C, D)
  const [scannedAnswers, setScannedAnswers] = useState<Record<string, string>>({});
  const [totalScores, setTotalScores] = useState<Record<string, number>>({});
  const [isSaving, setIsSaving] = useState(false);

  // Class management
  const [classes, setClasses] = useState<Class[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [showClassModal, setShowClassModal] = useState(false);
  const [newClassName, setNewClassName] = useState('');
  const [newClassStudents, setNewClassStudents] = useState('');

  const webcamRef = useRef<Webcam>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [visualFeedback, setVisualFeedback] = useState<{ id: string, name: string, answer: string, timestamp: number } | null>(null);

  // Use refs to access latest state inside requestAnimationFrame callback without stale closures
  const classesRef = useRef(classes);
  const selectedClassIdRef = useRef(selectedClassId);

  const [phoneId] = useState(() => {
    let id = sessionStorage.getItem('paperModePhoneId');
    if (!id) {
      id = Math.random().toString(36).substring(7);
      sessionStorage.setItem('paperModePhoneId', id);
    }
    return id;
  });

  useEffect(() => {
    classesRef.current = classes;
    selectedClassIdRef.current = selectedClassId;
  }, [classes, selectedClassId]);

  useEffect(() => {
    // If we are a scanner and there's no master phone yet, claim it
    if (isScannerOnly && session && !session.masterPhoneId) {
      api.updatePaperModeControl(sessionId!, { masterPhoneId: phoneId, paperModeState: 'waiting_for_phone' });
    }
  }, [isScannerOnly, session?.masterPhoneId, sessionId, phoneId]);

  const isMasterPhone = isScannerOnly && session?.masterPhoneId === phoneId;

  useEffect(() => {
    // Clear visual feedback after a short time
    if (visualFeedback) {
      const timer = setTimeout(() => {
        setVisualFeedback(null);
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [visualFeedback]);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    if (sessionId) {
      loadData(sessionId);
      if (!isScannerOnly) {
        loadClasses();
      }
      unsubscribe = api.subscribeToSession(sessionId, (s) => {
        if (s) {
          setSession(s);
          if (s.currentQuestionIdx !== undefined) setCurrentQuestionIdx(s.currentQuestionIdx);
          if (s.scannedAnswers !== undefined) setScannedAnswers(s.scannedAnswers);
        }
      });
    }
    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [sessionId, isScannerOnly]);

  const loadData = async (id: string) => {
    try {
      const s = await api.getSession(id);
      if (s) {
        setSession(s);
        const q = await api.getQuiz(s.quizId);
        setQuiz(q);
        if (s.currentQuestionIdx !== undefined) setCurrentQuestionIdx(s.currentQuestionIdx);
        if (s.scannedAnswers !== undefined) setScannedAnswers(s.scannedAnswers);
        if (s.classId) {
          setSelectedClassId(s.classId);
          try {
            const cls = await api.getClass(s.classId);
            if (cls) {
              setClasses(prev => {
                if (prev.some(c => c.id === cls.id)) return prev;
                return [...prev, cls];
              });
            }
          } catch (e) {
            console.error("Failed to load class for session", e);
          }
        }
      }
    } catch (error: any) {
      alert(error.message);
    }
  };

  const loadClasses = async () => {
    if (isScannerOnly) return;
    try {
      const data = await api.getMyClasses();
      setClasses(data);
    } catch (error) {
      console.error("Failed to load classes", error);
    }
  };

  const handleCreateClass = async () => {
    if (!newClassName.trim() || !newClassStudents.trim()) {
      alert('Vui lòng nhập tên lớp và danh sách học sinh!');
      return;
    }

    const lines = newClassStudents.split('\n');
    const students = lines.map(line => {
      const match = line.trim().match(/^(\d+)\s+(.+)$/);
      if (match) {
        return { id: match[1], name: match[2].trim() };
      }
      return null;
    }).filter(s => s !== null) as {id: string, name: string}[];

    if (students.length === 0) {
      alert('Danh sách học sinh không hợp lệ. Vui lòng nhập theo định dạng: "Số_thứ_tự Họ_và_tên" trên mỗi dòng.');
      return;
    }

    try {
      const classId = await api.saveClass(newClassName, students);
      await loadClasses();
      setSelectedClassId(classId);
      setShowClassModal(false);
      setNewClassName('');
      setNewClassStudents('');
      alert('Đã tạo lớp thành công!');
    } catch (error: any) {
      alert(error.message);
    }
  };

  const processFrame = useCallback(() => {
    if (!isScanning) return;

    const video = webcamRef.current?.video;
    const canvas = canvasRef.current;

    if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
      // Scale down for faster scanning
      const maxWidth = 600;
      const scale = Math.min(1, maxWidth / video.videoWidth);
      canvas.width = video.videoWidth * scale;
      canvas.height = video.videoHeight * scale;
      
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        
        const code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: "dontInvert",
        });

        if (code) {
          let studentId = null;
          if (code.data.startsWith('student:')) {
            studentId = code.data.split(':')[1];
          } else if (code.data.startsWith('S') && !isNaN(Number(code.data.substring(1)))) {
            studentId = code.data.substring(1);
          }

          if (studentId) {
            // Calculate orientation
            const { topLeftCorner, topRightCorner } = code.location;
            const dx = topRightCorner.x - topLeftCorner.x;
          const dy = topRightCorner.y - topLeftCorner.y;
          const angle = Math.atan2(dy, dx) * (180 / Math.PI);
          
          let answer = '';
          if (angle >= -45 && angle < 45) answer = 'A';
          else if (angle >= -135 && angle < -45) answer = 'B';
          else if (angle >= 45 && angle < 135) answer = 'D';
          else answer = 'C'; // 135 to 180 or -180 to -135

          setScannedAnswers(prev => {
            if (prev[studentId] !== answer) {
              // Play a tiny beep sound for feedback
              const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/2019/2019-preview.mp3');
              audio.volume = 0.2;
              audio.play().catch(() => {});
              
              const newAnswers = { ...prev, [studentId]: answer };
              if (sessionId) {
                api.updateSessionPaperModeState(sessionId, currentQuestionIdx, newAnswers).catch(console.error);
              }

              let studentName = `Học sinh ${studentId}`;
              if (selectedClassIdRef.current) {
                const selectedClass = classesRef.current.find(c => c.id === selectedClassIdRef.current);
                const s = selectedClass?.students.find(s => s.id === studentId);
                if (s) {
                   studentName = s.name;
                }
              }

              setVisualFeedback({
                id: studentId,
                name: studentName,
                answer: answer,
                timestamp: Date.now()
              });

              return newAnswers;
            }
            return prev;
          });
          }
        }
      }
    }
    
    if (isScanning) {
      requestAnimationFrame(processFrame);
    }
  }, [isScanning, sessionId, currentQuestionIdx]);

  useEffect(() => {
    if (isScanning) {
      const animationId = requestAnimationFrame(processFrame);
      return () => cancelAnimationFrame(animationId);
    }
  }, [isScanning, processFrame]);

  const handleNextQuestion = async () => {
    // Calculate scores for current question
    if (!quiz || !sessionId) return;
    const currentQ = quiz.questions[currentQuestionIdx];
    
    const newScores = { ...totalScores };
    Object.entries(scannedAnswers).forEach(([studentId, answer]) => {
      if (answer === currentQ.correctAnswer) {
        newScores[studentId] = (newScores[studentId] || 0) + 10;
      } else if (!newScores[studentId]) {
        newScores[studentId] = 0; // Initialize if they answered wrong but haven't scored before
      }
    });
    setTotalScores(newScores);
    
    // Reset for next question
    setScannedAnswers({});
    // setIsScanning(false); // We want to keep scanning active if they are using the phone

    if (currentQuestionIdx < quiz.questions.length - 1) {
      const nextIdx = currentQuestionIdx + 1;
      setCurrentQuestionIdx(nextIdx);
      try {
        await api.updateSessionPaperModeState(sessionId, nextIdx, {});
        await api.updatePaperModeControl(sessionId, { paperModeState: 'question_active' });
      } catch (error) {
        console.error("Failed to sync next question state", error);
      }
    } else {
      finishSession(newScores);
    }
  };

  const finishSession = async (finalScores: Record<string, number>) => {
    if (!sessionId) return;
    setIsSaving(true);
    try {
      const selectedClass = classes.find(c => c.id === selectedClassId);
      
      // Map scores to include actual student names if a class is selected
      const scoresToSave: Record<string, number> = {};
      const finalScoresWithNames: Record<string, number> = {};
      
      Object.entries(finalScores).forEach(([studentId, score]) => {
        let name = `Học sinh ${studentId}`;
        if (selectedClass) {
          const student = selectedClass.students.find(s => s.id === studentId);
          if (student) name = student.name;
        }
        // We pass the mapped name to api.savePaperModeScores by modifying the api or just passing it.
        // Wait, api.savePaperModeScores currently hardcodes "Học sinh ${studentId}".
        // Let's update api.ts to accept a map of studentId -> { name, score } instead, or we can just save it here directly.
        // For now, let's just use the existing api, but we need to update api.ts to accept names.
      });

      await api.savePaperModeScores(sessionId, finalScores, selectedClass);
      await api.updateSessionStatus(sessionId, 'finished');
      alert('Đã hoàn thành phiên thi và lưu điểm!');
      setIsSaving(false);
    } catch (error: any) {
      alert(error.message);
      setIsSaving(false);
    }
  };

  useEffect(() => {
    if (session?.status === 'finished') {
      setIsScanning(false);
    }
  }, [session?.status]);

  if (!session || !quiz) return <div className="min-h-screen flex items-center justify-center">Đang tải...</div>;

  const currentQ = quiz.questions[currentQuestionIdx];

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-white px-4 py-3 shadow-sm flex justify-between items-center sticky top-0 z-10">
        <div className="flex items-center gap-4">
          <button onClick={() => navigate(user ? '/admin' : '/')} className="p-2 hover:bg-gray-100 rounded-full">
            <ArrowLeft size={24} />
          </button>
          <div>
            <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
              Paper Mode: {quiz.title}
              {isScannerOnly && (
                <span className="text-xs bg-amber-100 text-amber-800 px-2.5 py-0.5 rounded-full font-medium">
                  Máy quét
                </span>
              )}
            </h1>
            <p className="text-sm text-gray-500">
              {session.status === 'finished' ? 'Đã kết thúc' : `Câu ${currentQuestionIdx + 1} / ${quiz.questions.length}`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 bg-amber-100 px-3 py-1.5 rounded-full text-amber-800 font-medium">
            <Users size={18} />
            {Object.keys(scannedAnswers).length} đã quét
          </div>
          {session.status === 'finished' ? (
            <button 
              onClick={() => navigate('/admin', { state: { tab: 'sessions', sessionId: session.id } })}
              className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-xl font-bold transition-colors"
            >
              Xem kết quả
            </button>
          ) : (
            !isScannerOnly && (
              <button 
                onClick={handleNextQuestion}
                disabled={isSaving}
                className="flex items-center gap-2 px-4 py-2 bg-gray-900 hover:bg-gray-800 text-white rounded-xl font-bold transition-colors disabled:opacity-50"
              >
                {currentQuestionIdx < quiz.questions.length - 1 ? (
                  <>Câu tiếp theo <ChevronRight size={20} /></>
                ) : (
                  <>{isSaving ? 'Đang lưu...' : 'Kết thúc & Lưu'} <Save size={20} /></>
                )}
              </button>
            )
          )}
        </div>
      </header>

      <main className="flex-1 flex flex-col lg:flex-row p-4 gap-4 max-w-7xl mx-auto w-full h-[calc(100vh-4rem)]">
        {session.status === 'finished' ? (
          <div className="flex-1 bg-white rounded-2xl shadow-sm border border-gray-200 p-8 flex flex-col items-center justify-center text-center">
            <div className="w-24 h-24 bg-green-100 text-green-600 rounded-full flex items-center justify-center mb-6">
              <CheckCircle2 size={48} />
            </div>
            <h2 className="text-3xl font-bold text-gray-900 mb-4">Phiên thi đã kết thúc!</h2>
            <p className="text-gray-600 mb-8 max-w-md">
              Tất cả điểm số đã được lưu thành công. Bạn có thể xem bảng xếp hạng và chi tiết điểm số của học sinh trong phần quản trị.
            </p>
            <button 
              onClick={() => navigate('/admin', { state: { tab: 'sessions', sessionId: session.id } })}
              className="px-8 py-3 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-bold transition-colors text-lg shadow-md"
            >
              Xem bảng xếp hạng
            </button>
          </div>
        ) : (
          <>
            {/* Left: Question Display (Hidden in scanner-only mode) */}
            {!isScannerOnly && (
              <div className="flex-1 bg-white rounded-2xl shadow-sm border border-gray-200 p-8 flex flex-col overflow-y-auto">
                {!session.masterPhoneId ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center">
                    <h2 className="text-3xl font-bold mb-4">Kết nối điện thoại của bạn</h2>
                    <p className="text-gray-600 mb-8 max-w-md">Sử dụng điện thoại quét mã QR bên dưới để làm máy quét thẻ và điều khiển phiên thi.</p>
                    <QRCodeSVG value={`${window.location.origin}${window.location.pathname}?scanner=true`} size={250} level="M" />
                  </div>
                ) : session.paperModeState === 'waiting_for_phone' ? (
                  <div className="flex-1 flex flex-col items-center justify-center">
                    <Smartphone size={64} className="text-indigo-400 mb-4 animate-bounce" />
                    <h2 className="text-2xl font-bold text-gray-500 animate-pulse">Chờ điều khiển từ điện thoại...</h2>
                  </div>
                ) : (
                  <>
                    <h2 className="text-3xl font-bold text-gray-900 mb-6 leading-tight">
                      {currentQ.question}
                    </h2>
                    
                    {currentQ.imageUrl && (
                      <div className="w-full rounded-xl overflow-hidden mb-6 flex-1 min-h-[200px] flex justify-center items-center">
                        <img src={getDirectMediaUrl(currentQ.imageUrl, 'image')} alt="Question media" className="max-w-full max-h-[40vh] object-contain rounded-lg shadow-sm" referrerPolicy="no-referrer" />
                      </div>
                    )}

                    {currentQ.audioUrl && (
                      <div className="w-full bg-white p-4 rounded-xl shadow-sm border border-gray-200 mb-6">
                        <audio controls className="w-full h-12">
                          <source src={getDirectMediaUrl(currentQ.audioUrl, 'audio')} />
                        </audio>
                      </div>
                    )}
                    
                    {currentQ.videoUrl && (
                      <div className="w-full rounded-xl overflow-hidden shadow-sm border border-gray-200 mb-6 flex justify-center bg-black flex-1 min-h-[200px]">
                        <video controls className="w-full max-h-[40vh] object-contain">
                          <source src={getDirectMediaUrl(currentQ.videoUrl, 'video')} />
                        </video>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-auto shrink-0">
                      {(!currentQ.type || currentQ.type === 'multiple_choice') && (['A', 'B', 'C', 'D'] as const).map((opt) => {
                        const isCorrect = currentQ.correctAnswer === opt;
                        const showHighlight = session.paperModeState === 'showing_answer' && isCorrect;
                        
                        return (
                          <div key={opt} className={`p-5 rounded-2xl border-2 text-xl font-semibold flex items-center shadow-sm transition-colors ${showHighlight ? 'border-green-500 bg-green-50' : 'border-gray-200 bg-gray-50'}`}>
                            <span className={`w-12 h-12 rounded-full border-2 flex items-center justify-center mr-4 text-2xl shrink-0 shadow-sm ${showHighlight ? 'bg-green-500 border-green-600 text-white' : 'bg-white border-gray-300 text-gray-700'}`}>
                              {opt}
                            </span>
                            <span className={`break-words line-clamp-3 ${showHighlight ? 'text-green-900' : 'text-gray-800'}`}>{String(currentQ[`option${opt}` as keyof Question] || '')}</span>
                          </div>
                        );
                      })}
                      {currentQ.type === 'true_false' && (['A', 'B'] as const).map((opt) => {
                        const isCorrect = currentQ.correctAnswer === opt;
                        const showHighlight = session.paperModeState === 'showing_answer' && isCorrect;
                        
                        return (
                          <div key={opt} className={`p-5 rounded-2xl border-2 text-xl font-semibold flex items-center shadow-sm transition-colors ${showHighlight ? 'border-green-500 bg-green-50' : 'border-gray-200 bg-gray-50'}`}>
                            <span className={`w-12 h-12 rounded-full border-2 flex items-center justify-center mr-4 text-2xl shrink-0 shadow-sm ${showHighlight ? 'bg-green-500 border-green-600 text-white' : 'bg-white border-gray-300 text-gray-700'}`}>
                              {opt}
                            </span>
                            <span className={`break-words line-clamp-3 ${showHighlight ? 'text-green-900' : 'text-gray-800'}`}>{opt === 'A' ? 'Đúng' : 'Sai'}</span>
                          </div>
                        );
                      })}
                    </div>
                    
                    {(currentQ.type === 'short_answer' || currentQ.type === 'fill_blank' || currentQ.type === 'matching') && (
                      <div className="mt-auto p-4 bg-red-50 border border-red-200 rounded-xl text-red-700">
                        <p className="font-bold">Lưu ý:</p>
                        <p>Dạng câu hỏi này ({currentQ.type === 'short_answer' ? 'Trả lời ngắn' : currentQ.type === 'fill_blank' ? 'Điền khuyết' : 'Ghép nối'}) không được hỗ trợ trong chế độ quét thẻ giấy. Vui lòng bỏ qua câu này.</p>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Right: Scanner & Status */}
            <div className={`w-full ${isScannerOnly ? 'max-w-3xl mx-auto' : 'lg:w-[300px] xl:w-[400px] hidden lg:flex'} flex-col gap-4 shrink-0`}>
              {isScannerOnly && (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden flex flex-col">
                  <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-gray-50">
                    <h3 className="font-bold text-gray-900 flex items-center gap-2">
                      <Camera size={20} className="text-amber-500" />
                      Máy quét
                    </h3>
                    <div className="flex items-center gap-3">
                      <div className="bg-gray-100 px-3 py-1 rounded-full text-sm font-bold text-gray-700">
                        Đã quét: <span className="text-amber-600">{Object.keys(scannedAnswers).length}</span>/{classes.find(c => c.id === selectedClassId)?.students.length || 60}
                      </div>
                      <button
                        onClick={() => setIsScanning(!isScanning)}
                        className={`px-4 py-1.5 rounded-lg text-sm font-bold transition-colors ${
                          isScanning ? 'bg-red-100 text-red-700 hover:bg-red-200' : 'bg-amber-500 text-white hover:bg-amber-600'
                        }`}
                      >
                        {isScanning ? 'Dừng' : 'Quét'}
                      </button>
                    </div>
                  </div>
                  <div className="relative aspect-video bg-black">
                    {isScanning ? (
                      <>
                        {/* @ts-ignore */}
                        <Webcam
                          ref={webcamRef}
                          audio={false}
                          videoConstraints={{ facingMode: "environment" }}
                          className="w-full h-full object-cover"
                        />
                        <canvas ref={canvasRef} className="hidden" />
                        <div className={`absolute inset-0 border-4 m-4 rounded-xl pointer-events-none transition-colors duration-300 ${visualFeedback ? 'border-green-500' : 'border-amber-500/50'}`}></div>
                        
                        {/* Visual Feedback Overlay */}
                        {visualFeedback && (
                          <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10 bg-green-500/10 backdrop-blur-sm animate-in fade-in duration-200">
                            <div className="bg-white rounded-2xl shadow-2xl p-6 flex flex-col items-center transform animate-in zoom-in-90 duration-200">
                              <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center mb-3">
                                <CheckCircle2 size={32} />
                              </div>
                              <p className="text-xl font-bold text-gray-900">{visualFeedback.name}</p>
                              <div className="mt-2 text-xl font-bold text-green-600 flex items-center gap-2">
                                Đã ghi nhận!
                              </div>
                            </div>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center text-gray-500 flex-col gap-2">
                        <Camera size={48} className="opacity-20" />
                        <p>Camera đang tắt</p>
                      </div>
                    )}
                  </div>
                </div>
              )}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 flex-1 overflow-y-auto flex flex-col">
                <div className="flex justify-between items-center mb-4">
                  <h3 className="font-bold text-gray-900">Trạng thái học sinh</h3>
                  {!isScannerOnly ? (
                    <div className="flex gap-2">
                      <select 
                        value={selectedClassId}
                        onChange={(e) => setSelectedClassId(e.target.value)}
                        className="text-sm border border-gray-300 rounded-lg px-2 py-1 outline-none focus:border-amber-500"
                      >
                        <option value="">-- Chọn lớp --</option>
                        {classes.map(c => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                      <button 
                        onClick={() => setShowClassModal(true)}
                        className="text-sm bg-indigo-50 text-indigo-600 px-2 py-1 rounded-lg hover:bg-indigo-100 font-medium"
                      >
                        + Lớp mới
                      </button>
                    </div>
                  ) : (
                    selectedClassId && (
                      <span className="text-xs bg-indigo-50 text-indigo-700 px-2.5 py-1 rounded-full font-semibold">
                        {classes.find(c => c.id === selectedClassId)?.name || 'Lớp học'}
                      </span>
                    )
                  )}
                </div>
                
                {selectedClassId ? (
                  <div className="flex-1 overflow-y-auto pr-2 space-y-2">
                    {[...(classes.find(c => c.id === selectedClassId)?.students || [])]
                      .sort((a, b) => {
                        const hasA = scannedAnswers[a.id] ? 1 : 0;
                        const hasB = scannedAnswers[b.id] ? 1 : 0;
                        if (hasA !== hasB) return hasB - hasA;
                        return Number(a.id) - Number(b.id);
                      })
                      .map(student => {
                      const answer = scannedAnswers[student.id];
                      return (
                        <div key={student.id} className={`flex items-center justify-between p-3 rounded-xl border-2 transition-all ${answer ? 'bg-green-50 border-green-500 shadow-sm' : 'bg-gray-50 border-gray-200 opacity-80'}`}>
                          <div className="flex items-center gap-3">
                            <span className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold shadow-sm ${answer ? 'bg-green-500 text-white' : 'bg-gray-200 text-gray-500'}`}>
                              {student.id}
                            </span>
                            <span className={`font-bold text-sm ${answer ? 'text-green-800' : 'text-gray-500'}`}>{student.name}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            {answer ? (
                              <CheckCircle2 className="text-green-500" size={24} />
                            ) : (
                              <span className="text-xs font-medium text-gray-400 bg-gray-100 px-2 py-1 rounded-md flex items-center gap-1">
                                Đang chờ
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="grid grid-cols-5 sm:grid-cols-8 lg:grid-cols-5 gap-2 content-start">
                    {Array.from({ length: 60 })
                      .map((_, i) => ({ id: String(i + 1) }))
                      .sort((a, b) => {
                        const hasA = scannedAnswers[a.id] ? 1 : 0;
                        const hasB = scannedAnswers[b.id] ? 1 : 0;
                        if (hasA !== hasB) return hasB - hasA;
                        return Number(a.id) - Number(b.id);
                      })
                      .map(({ id }) => {
                      const answer = scannedAnswers[id];
                      return (
                        <div 
                          key={id} 
                          className={`aspect-square rounded-xl flex items-center justify-center text-lg font-bold border-2 transition-all ${
                            answer 
                              ? 'bg-green-50 border-green-500 text-green-700 shadow-sm' 
                              : 'bg-gray-50 border-gray-200 text-gray-400 opacity-70'
                          }`}
                        >
                          {id}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              
              {/* Phone Controls */}
              {isMasterPhone && (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 mt-auto flex flex-col gap-3">
                  <h3 className="font-bold text-gray-900 text-center mb-2">Điều khiển phiên thi</h3>
                  <div className="grid grid-cols-2 gap-3">
                    {session.paperModeState !== 'question_active' && session.paperModeState !== 'showing_answer' ? (
                      <button 
                        onClick={() => api.updatePaperModeControl(sessionId!, { paperModeState: 'question_active' })}
                        className="col-span-2 py-3 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-bold transition-colors shadow-sm"
                      >
                        Bắt đầu câu hỏi
                      </button>
                    ) : session.paperModeState === 'question_active' ? (
                      <button 
                        onClick={() => api.updatePaperModeControl(sessionId!, { paperModeState: 'showing_answer' })}
                        className="col-span-2 py-3 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-bold transition-colors shadow-sm"
                      >
                        Kết thúc & Hiện đáp án
                      </button>
                    ) : (
                      <button 
                        onClick={handleNextQuestion}
                        disabled={isSaving}
                        className="col-span-2 py-3 bg-gray-900 hover:bg-gray-800 text-white rounded-xl font-bold transition-colors shadow-sm disabled:opacity-50"
                      >
                        {currentQuestionIdx < quiz.questions.length - 1 ? 'Chuyển câu tiếp theo' : (isSaving ? 'Đang lưu...' : 'Kết thúc & Lưu')}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </main>

      {/* Create Class Modal */}
      {showClassModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-gray-50">
              <h3 className="font-bold text-gray-900 flex items-center gap-2">
                <Users size={20} className="text-indigo-500" />
                Tạo lớp học mới
              </h3>
              <button onClick={() => setShowClassModal(false)} className="text-gray-400 hover:text-gray-600">
                <XCircle size={24} />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Tên lớp</label>
                <input 
                  type="text" 
                  value={newClassName}
                  onChange={(e) => setNewClassName(e.target.value)}
                  placeholder="VD: Lớp 10A1"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Danh sách học sinh</label>
                <p className="text-xs text-gray-500 mb-2">Dán danh sách theo định dạng: "Số_thứ_tự Họ_và_tên" trên mỗi dòng. VD:<br/>1 Nguyễn Văn A<br/>2 Trần Thị B</p>
                <textarea 
                  value={newClassStudents}
                  onChange={(e) => setNewClassStudents(e.target.value)}
                  placeholder="1 Nguyễn Văn A&#10;2 Trần Thị B"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none h-48 resize-none font-mono text-sm"
                />
              </div>
            </div>
            <div className="p-4 border-t border-gray-100 bg-gray-50 flex justify-end gap-3">
              <button 
                onClick={() => setShowClassModal(false)}
                className="px-4 py-2 text-gray-600 font-medium hover:bg-gray-200 rounded-lg transition-colors text-sm"
              >
                Hủy
              </button>
              <button 
                onClick={handleCreateClass}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg shadow-sm transition-colors text-sm"
              >
                Lưu lớp học
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Connect Phone Modal */}
      {showConnectPhone && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 backdrop-blur-sm">
          <div className="bg-white rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl p-8 flex flex-col items-center text-center">
            <div className="w-16 h-16 bg-indigo-100 text-indigo-600 rounded-full flex items-center justify-center mb-4">
              <Smartphone size={32} />
            </div>
            <h3 className="text-2xl font-bold text-gray-900 mb-2">Sử dụng điện thoại</h3>
            <p className="text-gray-600 mb-8">
              Quét mã QR dưới đây bằng điện thoại của bạn để dùng làm máy quét đáp án.
            </p>
            <div className="bg-white p-4 rounded-2xl shadow-sm border-2 border-gray-100 mb-8">
              <QRCodeSVG 
                value={`${window.location.origin}${window.location.pathname}?scanner=true`}
                size={200}
                level="M"
              />
            </div>
            <button 
              onClick={() => setShowConnectPhone(false)}
              className="w-full py-3 bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold rounded-xl transition-colors"
            >
              Đóng
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
