import toast from 'react-hot-toast';
import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { MathJax } from 'better-react-mathjax';
import { ArrowLeft, BellRing, CheckCircle2, XCircle, Trophy, Clock, BrainCircuit, KeyRound, Send, Volume2, VolumeX } from 'lucide-react';
import { api } from '../services/api';
import { generateQuestions } from '../services/gemini';
import { Question, Session, Class } from '../types';
import { getDirectMediaUrl } from '../lib/utils';
import { MatchingQuestionView } from '../components/MatchingQuestionView';

export default function Player() {
  const navigate = useNavigate();
  const [playerName, setPlayerName] = useState('');
  const [deviceId] = useState(() => Math.random().toString(36).substring(2, 15));
  
  const [gameMode, setGameMode] = useState<'session' | 'ai' | 'preview'>('session');
  const [pin, setPin] = useState('');
  const [previewQuizId, setPreviewQuizId] = useState('');
  const [aiTopic, setAiTopic] = useState('');
  const [aiCount, setAiCount] = useState(5);
  const [aiTimeLimit, setAiTimeLimit] = useState(15);
  const [questionTimeLimit, setQuestionTimeLimit] = useState(15);

  const [gameState, setGameState] = useState<'login' | 'select-name' | 'waiting' | 'playing' | 'result'>('login');
  
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState(0);
  const [score, setScore] = useState(0);
  const scoreRef = useRef(0);
  const [currentSession, setCurrentSession] = useState<Session | null>(null);
  const [selectedClass, setSelectedClass] = useState<Class | null>(null);
  const [isLoadingSession, setIsLoadingSession] = useState(false);
  
  const [timeLeft, setTimeLeft] = useState(15);
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const answersRef = useRef({ selectedAnswer, shortAnswerText: '', complexAnswer: '[]', matchingPairs: [] as {left: string, right: string}[] });
  const [isAnswerChecked, setIsAnswerChecked] = useState(false);
  const [playerAnswers, setPlayerAnswers] = useState<Record<number, string>>({});

  // New states for new question types
  const [shortAnswerText, setShortAnswerText] = useState('');
  const [complexAnswer, setComplexAnswer] = useState('[]');
  const [matchingPairs, setMatchingPairs] = useState<{left: string, right: string}[]>([]);
  const [selectedLeft, setSelectedLeft] = useState<string | null>(null);
  const [shuffledRight, setShuffledRight] = useState<{letter: string, text: string}[]>([]);

  const [isMusicMuted, setIsMusicMuted] = useState(false);
  const shouldHideAnswers = currentSession?.hideAnswersUntilEnd && currentSession?.status !== 'finished';
  
  useEffect(() => {
    answersRef.current = {
      selectedAnswer: selectedAnswer || '',
      shortAnswerText,
      complexAnswer,
      matchingPairs
    };
  }, [selectedAnswer, shortAnswerText, complexAnswer, matchingPairs]);

  // Audio refs
  const correctSound = useRef<HTMLAudioElement | null>(null);
  const wrongSound = useRef<HTMLAudioElement | null>(null);
  const bellSound = useRef<HTMLAudioElement | null>(null);
  const bgMusic = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    // Initialize sounds
    correctSound.current = new Audio('https://assets.mixkit.co/active_storage/sfx/2000/2000-preview.mp3');
    wrongSound.current = new Audio('https://assets.mixkit.co/active_storage/sfx/2003/2003-preview.mp3');
    bellSound.current = new Audio('https://assets.mixkit.co/active_storage/sfx/2019/2019-preview.mp3');
    
    // Nhạc nền "Bốc thăm trúng thưởng" lặp lại trong suốt quá trình thi
    bgMusic.current = new Audio('/audio/boc-tham-trung-thuong.mp3');
    bgMusic.current.loop = true;
    bgMusic.current.volume = 0.25;

    // Check for PIN or Preview in URL
    const searchParams = new URLSearchParams(window.location.search);
    const urlPin = searchParams.get('pin');
    const urlPreview = searchParams.get('preview');
    
    if (urlPin) {
      setPin(urlPin);
      setGameMode('session');
    } else if (urlPreview) {
      setPreviewQuizId(urlPreview);
      setGameMode('preview');
      setPlayerName('Giáo viên (Xem trước)');
      // Auto join if it's a preview
      setTimeout(() => handleJoin(urlPreview), 500);
    }
  }, []);

  const handleJoin = async (overridePreviewId?: string) => {
    const currentPreviewId = overridePreviewId || previewQuizId;
    
    if (gameMode === 'ai' && !playerName.trim()) {
      toast.error('Vui lòng nhập tên của bạn!');
      return;
    }

    if (gameMode === 'ai' && !aiTopic.trim()) {
      toast.error('Vui lòng nhập chủ đề!');
      return;
    }

    if (gameMode === 'session' && !pin.trim()) {
      toast.error('Vui lòng nhập mã PIN!');
      return;
    }

    setIsLoadingSession(true);
    try {
      let data: Question[] = [];
      let limit = 15;
      
      if (gameMode === 'ai') {
        setGameState('waiting');
        data = await generateQuestions(aiTopic, aiCount);
        limit = aiTimeLimit;
      } else if (gameMode === 'preview' && currentPreviewId) {
        setGameState('waiting');
        const quiz = await api.getQuiz(currentPreviewId);
        data = quiz.questions;
        limit = quiz.timeLimit || 15;
      } else {
        const session = await api.getSessionByPin(pin);
        if (!session) {
          toast.error('Không tìm thấy phiên thi với mã PIN này, hoặc phiên thi đã kết thúc.');
          setIsLoadingSession(false);
          return;
        }

        // If this is a Paper Mode session, directly open as scanner without login!
        if (session.paperModeState !== undefined || session.masterPhoneId !== undefined) {
          toast.success('Đã nhận diện phiên thi Chế độ giấy (Paper Mode)! Mở máy quét ngay.');
          navigate(`/paper-mode/${session.id}?scanner=true`);
          setIsLoadingSession(false);
          return;
        }
        
        // Check start time
        if (session.startTime) {
          const start = session.startTime.toDate ? session.startTime.toDate() : new Date(session.startTime.seconds * 1000);
          if (start > new Date()) {
            toast.error(`Phiên thi chưa bắt đầu. Thời gian bắt đầu: ${start.toLocaleString('vi-VN')}`);
            setIsLoadingSession(false);
            return;
          }
        }

        // Check end time
        if (session.endTime) {
          const end = session.endTime.toDate ? session.endTime.toDate() : new Date(session.endTime.seconds * 1000);
          if (end < new Date()) {
            toast.error(`Phiên thi đã kết thúc vào lúc: ${end.toLocaleString('vi-VN')}`);
            setIsLoadingSession(false);
            return;
          }
        }

        setCurrentSession(session);
        
        // Check if session has a class
        if (session.classId) {
          const cls = await api.getClass(session.classId);
          if (cls) {
            setSelectedClass(cls);
            setGameState('select-name');
            setIsLoadingSession(false);
            return;
          }
        }

        // If no class, but player name is empty, ask for it
        if (!playerName.trim()) {
          toast.error('Vui lòng nhập tên của bạn!');
          setIsLoadingSession(false);
          return;
        }

        setGameState('waiting');
        const quiz = await api.getQuiz(session.quizId);
        data = quiz.questions;
        limit = session.timeLimit || 15;
      }

      if (data && data.length > 0) {
        setQuestions(data);
        setSelectedAnswer(null);
        setComplexAnswer('[]');
        setIsAnswerChecked(false);
        setShortAnswerText('');
        setMatchingPairs([]);
        setSelectedLeft(null);
        if (data[0].type === 'matching' && data[0].matchingPairs) {
          const shuffled = [...data[0].matchingPairs.map(p => p.right)].sort(() => Math.random() - 0.5);
          setShuffledRight(shuffled.map((text, idx) => ({ letter: String.fromCharCode(65 + idx), text })));
        }
        setGameState('playing');
        
        setQuestionTimeLimit(limit);
        setTimeLeft(limit);
        
        if (bellSound.current) bellSound.current.play().catch(e => console.log(e));
      } else {
        toast.error('Không có câu hỏi nào trong bộ đề này.');
        setGameState('login');
      }
    } catch (error: any) {
      toast.error(error.message);
      setGameState('login');
    } finally {
      setIsLoadingSession(false);
    }
  };

  const handleSelectStudent = async (name: string) => {
    setPlayerName(name);
    if (!currentSession) return;
    
    setGameState('waiting');
    setIsLoadingSession(true);
    try {
      const quiz = await api.getQuiz(currentSession.quizId);
      const data = quiz.questions;
      
      if (data && data.length > 0) {
        setQuestions(data);
        setGameState('playing');
        
        const limit = data[0].timeLimit || currentSession?.timeLimit || 15;
        setQuestionTimeLimit(limit);
        setTimeLeft(limit);
        
        if (data[0].type === 'matching' && data[0].matchingPairs) {
          const shuffled = [...data[0].matchingPairs.map(p => p.right)].sort(() => Math.random() - 0.5);
          setShuffledRight(shuffled.map((text, idx) => ({ letter: String.fromCharCode(65 + idx), text })));
        }
        
        if (bellSound.current) bellSound.current.play().catch(e => console.log(e));
      } else {
        toast.error('Không có câu hỏi nào trong bộ đề này.');
        setGameState('login');
      }
    } catch (error: any) {
      toast.error(error.message);
      setGameState('login');
    } finally {
      setIsLoadingSession(false);
    }
  };

  // Ensure matching question options are properly initialized on question change
  useEffect(() => {
    if (!questions.length) return;
    const currentQ = questions[currentQuestionIdx];
    if (currentQ?.type === 'matching' && currentQ.matchingPairs && currentQ.matchingPairs.length > 0) {
      setShuffledRight(prev => {
        const rights = currentQ.matchingPairs!.map(p => p.right);
        const hasAll = prev.length === rights.length && rights.every(r => prev.some(p => p.text === r));
        if (hasAll) return prev;
        const shuffled = [...rights].sort(() => Math.random() - 0.5);
        return shuffled.map((text, idx) => ({ letter: String.fromCharCode(65 + idx), text }));
      });
    }
  }, [currentQuestionIdx, questions]);

  // Synchronize muted state
  useEffect(() => {
    if (bgMusic.current) {
      bgMusic.current.muted = isMusicMuted;
    }
  }, [isMusicMuted]);

  // Background music control ("Bốc thăm trúng thưởng" loop throughout quiz, paused if question has audio)
  useEffect(() => {
    if (gameState === 'playing') {
      const currentQ = questions[currentQuestionIdx];
      const hasQuestionAudio = Boolean(currentQ?.audioUrl || currentQ?.videoUrl);

      if (hasQuestionAudio || isMusicMuted) {
        bgMusic.current?.pause();
      } else {
        bgMusic.current?.play().catch(e => console.log("Autoplay blocked or waiting user interaction:", e));
      }
    } else {
      bgMusic.current?.pause();
      if (bgMusic.current) bgMusic.current.currentTime = 0;
    }

    return () => {
      bgMusic.current?.pause();
    };
  }, [gameState, currentQuestionIdx, questions, isMusicMuted]);

  // Handle first user interaction to resume/start background music smoothly
  useEffect(() => {
    const handleFirstInteraction = () => {
      if (gameState === 'playing' && bgMusic.current && bgMusic.current.paused && !isMusicMuted) {
        const currentQ = questions[currentQuestionIdx];
        if (!currentQ?.audioUrl && !currentQ?.videoUrl) {
          bgMusic.current.play().catch(() => {});
        }
      }
    };
    window.addEventListener('click', handleFirstInteraction, { once: true });
    return () => window.removeEventListener('click', handleFirstInteraction);
  }, [gameState, currentQuestionIdx, questions, isMusicMuted]);

  // Timer logic
  useEffect(() => {
    if (gameState === 'playing' && !isAnswerChecked && timeLeft > 0) {
      const timer = setTimeout(() => setTimeLeft(prev => prev - 1), 1000);
      return () => clearTimeout(timer);
    } else if (timeLeft === 0 && !isAnswerChecked) {
      handleTimeUp();
    }
  }, [timeLeft, gameState, isAnswerChecked]);


  const handleTimeUp = () => {
    const currentQ = questions[currentQuestionIdx];
    let ans = '';
    const state = answersRef.current;
    if (!currentQ.type || currentQ.type === 'multiple_choice') {
      ans = state.selectedAnswer;
    } else if (currentQ.type === 'short_answer') {
      ans = state.shortAnswerText;
    } else if (currentQ.type === 'true_false' || currentQ.type === 'fill_blank') {
      ans = state.complexAnswer;
    } else if (currentQ.type === 'matching') {
      ans = JSON.stringify(state.matchingPairs);
    }
    
    // Auto-submit
    handleAnswer(ans);
  };

  const handleAnswer = (answer: string) => {
    if (isAnswerChecked) return;
    
    setSelectedAnswer(answer);
    setIsAnswerChecked(true);
    setPlayerAnswers(prev => ({ ...prev, [currentQuestionIdx]: answer }));
    
    const currentQ = questions[currentQuestionIdx];
    let isCorrect = false;
    let pointsEarned = 0;

    if (!currentQ.type || currentQ.type === 'multiple_choice') {
      isCorrect = answer === currentQ.correctAnswer;
      pointsEarned = isCorrect ? 10 : 0;
    } else if (currentQ.type === 'short_answer') {
      isCorrect = answer.trim().toLowerCase() === (currentQ.correctAnswer || '').trim().toLowerCase();
      pointsEarned = isCorrect ? 10 : 0;
    } else if (currentQ.type === 'true_false') {
      const items = currentQ.trueFalseItems && currentQ.trueFalseItems.length > 0 
        ? currentQ.trueFalseItems.map(item => ({ id: item.id, text: item.text, isTrue: item.isTrue }))
        : currentQ.matchingPairs && currentQ.matchingPairs.length > 0
        ? currentQ.matchingPairs.map(pair => ({ id: pair.id || pair.left, text: pair.left, isTrue: pair.right === 'Đúng' }))
        : [];
      
      if (items.length > 0) {
        try {
          const answersArray = JSON.parse(answer) as {id: string, isTrue: boolean}[];
          let correctCount = 0;
          answersArray.forEach(ans => {
            const match = items.find(mp => mp.id === ans.id && mp.isTrue === ans.isTrue);
            if (match) correctCount++;
          });
          isCorrect = correctCount === items.length;
          pointsEarned = (10 / items.length) * correctCount;
        } catch (e) {
          isCorrect = false;
          pointsEarned = 0;
        }
      } else {
        isCorrect = answer === currentQ.correctAnswer;
        pointsEarned = isCorrect ? 10 : 0;
      }
    } else if (currentQ.type === 'fill_blank') {
      if (currentQ.fillBlankItems && currentQ.fillBlankItems.length > 0) {
        try {
          const answersArray = JSON.parse(answer) as {id: string, text: string}[];
          let correctCount = 0;
          answersArray.forEach(ans => {
            const item = currentQ.fillBlankItems?.find(i => i.id === ans.id);
            if (item && item.acceptedAnswers?.some(a => a.trim().toLowerCase() === ans.text.trim().toLowerCase())) {
              correctCount++;
            }
          });
          isCorrect = correctCount === currentQ.fillBlankItems.length;
          pointsEarned = (10 / currentQ.fillBlankItems.length) * correctCount;
        } catch (e) {
          isCorrect = false;
          pointsEarned = 0;
        }
      } else if (currentQ.matchingPairs && currentQ.matchingPairs.length > 0) {
        try {
          const answersArray = JSON.parse(answer) as {left: string, right: string}[];
          let correctCount = 0;
          answersArray.forEach(ans => {
            const isTextMatch = currentQ.matchingPairs?.find(mp => mp.left === ans.left && mp.right.trim().toLowerCase() === ans.right.trim().toLowerCase());
            if (isTextMatch) correctCount++;
          });
          isCorrect = correctCount === currentQ.matchingPairs.length;
          pointsEarned = (10 / currentQ.matchingPairs.length) * correctCount;
        } catch(e) {
          isCorrect = false;
          pointsEarned = 0;
        }
      } else {
        isCorrect = answer.trim().toLowerCase() === (currentQ.correctAnswer || '').trim().toLowerCase();
        pointsEarned = isCorrect ? 10 : 0;
      }
    } else if (currentQ.type === 'matching') {
      if (currentQ.matchingPairs && currentQ.matchingPairs.length > 0) {
        try {
          const answersArray = JSON.parse(answer) as {left: string, right: string}[];
          let correctCount = 0;
          answersArray.forEach(ans => {
            const match = currentQ.matchingPairs?.find(mp => mp.left === ans.left && mp.right === ans.right);
            if (match) correctCount++;
          });
          isCorrect = correctCount === currentQ.matchingPairs.length;
          pointsEarned = (10 / currentQ.matchingPairs.length) * correctCount;
        } catch (e) {
          isCorrect = false;
          pointsEarned = 0;
        }
      } else {
        isCorrect = false;
        pointsEarned = 0;
      }
    }
    
    if (pointsEarned > 0) {
      scoreRef.current = Number((scoreRef.current + pointsEarned).toFixed(2));
      setScore(scoreRef.current);
      if (pointsEarned === 10) {
        if (correctSound.current) correctSound.current.play().catch(e => console.log(e));
      } else {
        // Partial points can still play correct sound or something else, let's play correct
        if (correctSound.current) correctSound.current.play().catch(e => console.log(e));
      }
    } else {
      if (wrongSound.current) wrongSound.current.play().catch(e => console.log(e));
    }

    setTimeout(nextQuestion, 3000);
  };

  const nextQuestion = () => {
    if (currentQuestionIdx < questions.length - 1) {
      setCurrentQuestionIdx(prev => prev + 1);
      setSelectedAnswer(null);
    setComplexAnswer('[]');
      setIsAnswerChecked(false);
      setShortAnswerText('');
          setComplexAnswer('[]');
      setMatchingPairs([]);
      setSelectedLeft(null);
      
      const nextQ = questions[currentQuestionIdx + 1];
      const limit = nextQ.timeLimit || currentSession?.timeLimit || 15;
      setQuestionTimeLimit(limit);
      setTimeLeft(limit);
      
      if (nextQ.type === 'matching' && nextQ.matchingPairs) {
        const shuffled = [...nextQ.matchingPairs.map(p => p.right)].sort(() => Math.random() - 0.5);
        setShuffledRight(shuffled.map((text, idx) => ({ letter: String.fromCharCode(65 + idx), text })));
      }
    } else {
      finishGame();
    }
  };

  const finishGame = async () => {
    setGameState('result');
    const finalScore = scoreRef.current;
    
    if (gameMode === 'session' && currentSession) {
      try {
        await api.saveScore({
          sessionId: currentSession.id!,
          playerName,
          deviceId,
          score: finalScore,
        });
      } catch (error) {
        console.error("Failed to save score:", error);
      }
    }
  };

  if (gameState === 'login') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-rose-500 via-orange-500 to-amber-400 flex flex-col items-center justify-center p-4">
        <button onClick={() => navigate('/')} className="absolute top-4 left-4 p-2 text-white/80 hover:text-white">
          <ArrowLeft size={24} />
        </button>
        
        <div className="w-full max-w-sm bg-white rounded-3xl shadow-2xl p-8 text-center border-t-8 border-rose-500">
          <div className="w-20 h-20 bg-amber-100 rounded-full flex items-center justify-center mx-auto mb-6">
            {gameMode === 'ai' ? <BrainCircuit size={40} className="text-amber-500" /> : <KeyRound size={40} className="text-amber-500" />}
          </div>
          <h1 className="text-2xl font-bold text-gray-900 mb-6">
            {gameMode === 'preview' ? 'Chế độ xem trước' : 'Tham gia thi đấu'}
          </h1>
          
          {gameMode === 'preview' ? (
            <div className="space-y-2">
              <p className="text-gray-600 mb-4">Đang tải bộ đề để xem trước...</p>
              <button 
                onClick={() => handleJoin()}
                disabled={isLoadingSession}
                className="w-full py-4 bg-amber-500 hover:bg-amber-600 text-white rounded-2xl font-bold text-lg transition-colors disabled:opacity-50"
              >
                {isLoadingSession ? 'ĐANG TẢI...' : 'BẮT ĐẦU XEM TRƯỚC'}
              </button>
            </div>
          ) : (
            <>
          <div className="space-y-2">
            {/* Player Name is always needed for Session (if class exists) */}
            {(gameMode === 'session') && (
              <input 
                type="text" 
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="Nhập họ và tên của bạn"
                className="w-full px-4 py-4 bg-gray-50 border-2 border-gray-200 rounded-xl text-center text-lg font-semibold focus:border-amber-500 focus:ring-0 outline-none transition-colors"
                onKeyDown={(e) => e.key === 'Enter' && handleJoin()}
              />
            )}
            
            {gameMode === 'session' && (
              <input 
                type="text" 
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Mã PIN (VD: 123456)"
                className="w-full px-4 py-4 bg-gray-50 border-2 border-gray-200 rounded-xl text-center text-lg font-semibold tracking-widest focus:border-amber-500 focus:ring-0 outline-none transition-colors"
                onKeyDown={(e) => e.key === 'Enter' && handleJoin()}
              />
            )}

            <button 
              onClick={() => handleJoin()}
              disabled={isLoadingSession}
              className="w-full py-4 bg-gray-900 hover:bg-gray-800 disabled:bg-gray-400 text-white rounded-xl font-bold text-lg shadow-lg transition-transform active:scale-95 flex items-center justify-center gap-2"
            >
              {isLoadingSession ? (
                <>
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ĐANG TẢI...
                </>
              ) : (
                'BẮT ĐẦU'
              )}
            </button>
          </div>
          </>
          )}
        </div>
        
    </div>
  );
}
  if (gameState === 'select-name') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-rose-500 via-orange-500 to-amber-400 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl p-8 border-t-8 border-rose-500">
          <h1 className="text-2xl font-bold text-gray-900 mb-2 text-center">Chọn tên của bạn</h1>
          <p className="text-gray-500 text-center mb-6">Lớp: <span className="font-bold text-rose-600">{selectedClass?.name}</span></p>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[60vh] overflow-y-auto p-2 scrollbar-thin scrollbar-thumb-rose-200">
            {selectedClass?.students.map(student => (
              <button
                key={student.id}
                onClick={() => handleSelectStudent(student.name)}
                className="p-4 bg-gray-50 hover:bg-rose-50 border-2 border-gray-100 hover:border-rose-500 rounded-xl text-left transition-all group"
              >
                <div className="flex items-center gap-3">
                  <span className="w-8 h-8 bg-rose-100 text-rose-700 rounded-full flex items-center justify-center font-bold text-sm group-hover:bg-rose-500 group-hover:text-white transition-colors">
                    {student.id}
                  </span>
                  <span className="font-medium text-gray-700 group-hover:text-gray-900">{student.name}</span>
                </div>
              </button>
            ))}
          </div>
          
          <button 
            onClick={() => setGameState('login')}
            className="w-full mt-6 py-3 text-gray-500 font-medium hover:text-gray-700 transition-colors"
          >
            Quay lại
          </button>
        </div>
      </div>
    );
  }

  if (gameState === 'waiting') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-rose-500 to-orange-500 flex flex-col items-center justify-center p-4 text-white">
        <div className="animate-spin mb-4">
          <Clock size={48} />
        </div>
        <h2 className="text-2xl font-bold animate-pulse">
          {gameMode === 'ai' ? 'AI đang tạo câu hỏi...' : 'Đang tải câu hỏi...'}
        </h2>
      </div>
    );
  }

  if (gameState === 'result') {
    return (
      <div className="min-h-[100dvh] bg-orange-50 flex flex-col items-center p-4 sm:p-8 overflow-y-auto">
        <div className="w-full max-w-3xl bg-white rounded-3xl shadow-xl overflow-hidden border-t-8 border-rose-500 mb-8">
          <div className="p-6 sm:p-10 text-center bg-gradient-to-b from-rose-50 to-white">
            <div className="w-20 h-20 bg-rose-100 rounded-full flex items-center justify-center mx-auto mb-4 shadow-inner">
              <Trophy size={40} className="text-rose-500 drop-shadow-sm" />
            </div>
            <h1 className="text-3xl font-extrabold text-gray-900 mb-2">Hoàn thành!</h1>
            <p className="text-gray-500 mb-6 font-medium">Bạn đã hoàn thành bài kiểm tra</p>
            
            <div className="inline-block bg-white border-2 border-orange-100 rounded-2xl p-6 shadow-sm min-w-[200px]">
              <p className="text-sm text-orange-500 font-bold mb-1 uppercase tracking-wider">Tổng Điểm</p>
              <p className="text-6xl font-black text-transparent bg-clip-text bg-gradient-to-r from-orange-500 to-rose-500">
                {Math.round(score * 100) / 100}<span className="text-3xl text-gray-400">/{questions.length * 10}</span>
              </p>
            </div>
          </div>
          
          <div className="px-4 sm:px-8 pb-8">
            <h3 className="text-xl font-bold text-gray-800 mb-4 border-b pb-2 flex items-center gap-2">
              Chi tiết bài làm
            </h3>
            {shouldHideAnswers ? (
              <div className="text-center p-8 bg-gray-50 rounded-2xl border border-gray-100">
                <BrainCircuit className="w-12 h-12 text-gray-400 mx-auto mb-3 opacity-50" />
                <p className="text-gray-600 font-medium">Chi tiết đáp án đang được ẩn để đảm bảo tính công bằng.</p>
                <p className="text-sm text-gray-500 mt-1">Vui lòng đợi đến khi giáo viên kết thúc phiên thi để xem kết quả chi tiết.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {questions.map((q, idx) => {
                const pAns = playerAnswers[idx] || '';
                let pointsEarned = 0;
                let isFullyCorrect = false;
                
                const renderDetails = () => {
                  if (!q.type || q.type === 'multiple_choice') {
                    isFullyCorrect = pAns === q.correctAnswer;
                    pointsEarned = isFullyCorrect ? 10 : 0;
                    const optKey = `option${pAns}` as keyof typeof q;
                    const correctKey = `option${q.correctAnswer}` as keyof typeof q;
                    
                    return (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                        <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-100 shadow-sm">
                          <span className="block text-xs font-bold text-gray-400 mb-1.5 tracking-wider">BẠN CHỌN:</span>
                          <span className={`font-semibold text-base whitespace-pre-wrap ${isFullyCorrect ? 'text-green-600' : 'text-rose-600'}`}>
                            {pAns ? `${pAns}. ${q[optKey] || ''}` : 'Chưa trả lời'}
                          </span>
                        </div>
                        <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-100 shadow-sm">
                          <span className="block text-xs font-bold text-gray-400 mb-1.5 tracking-wider">ĐÁP ÁN ĐÚNG:</span>
                          <span className="font-semibold text-base text-gray-700 whitespace-pre-wrap">
                            {q.correctAnswer ? `${q.correctAnswer}. ${q[correctKey] || ''}` : ''}
                          </span>
                        </div>
                      </div>
                    );
                  }
                  
                  if (q.type === 'short_answer') {
                    isFullyCorrect = pAns.trim().toLowerCase() === (q.correctAnswer || '').trim().toLowerCase();
                    pointsEarned = isFullyCorrect ? 10 : 0;
                    return (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                        <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-100 shadow-sm">
                          <span className="block text-xs font-bold text-gray-400 mb-1.5 tracking-wider">BẠN CHỌN:</span>
                          <span className={`font-semibold text-base whitespace-pre-wrap ${isFullyCorrect ? 'text-green-600' : 'text-rose-600'}`}>
                            {pAns || 'Chưa trả lời'}
                          </span>
                        </div>
                        <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-100 shadow-sm">
                          <span className="block text-xs font-bold text-gray-400 mb-1.5 tracking-wider">ĐÁP ÁN ĐÚNG:</span>
                          <span className="font-semibold text-base text-gray-700 whitespace-pre-wrap">
                            {q.correctAnswer || ''}
                          </span>
                        </div>
                      </div>
                    );
                  }
                  
                  if (q.type === 'true_false') {
                    const items = q.trueFalseItems && q.trueFalseItems.length > 0
                      ? q.trueFalseItems.map(item => ({ id: item.id, text: item.text, isTrue: item.isTrue }))
                      : q.matchingPairs && q.matchingPairs.length > 0
                      ? q.matchingPairs.map(pair => ({ id: pair.id || pair.left, text: pair.left, isTrue: pair.right === 'Đúng' }))
                      : [];
                    
                    if (items.length === 0) return null;

                    let pairs: {id: string, isTrue: boolean}[] = [];
                    try { pairs = JSON.parse(pAns) as {id: string, isTrue: boolean}[]; } catch (e) {}
                    
                    let correctCount = 0;
                    items.forEach(item => {
                      const userAns = pairs.find(p => p.id === item.id);
                      if (userAns && userAns.isTrue === item.isTrue) correctCount++;
                    });
                    
                    isFullyCorrect = correctCount === items.length;
                    pointsEarned = (10 / items.length) * correctCount;
                    
                    return (
                      <div className="space-y-2">
                        {items.map((item, iIdx) => {
                          const userAns = pairs.find(p => p.id === item.id);
                          const isItemCorrect = userAns && userAns.isTrue === item.isTrue;
                          
                          return (
                            <div key={item.id} className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm bg-white p-3 rounded-xl border border-gray-100 shadow-sm">
                              <div>
                                <span className="block text-xs font-bold text-gray-400 mb-1">Ý {iIdx + 1}: {item.text}</span>
                                <span className={`font-semibold ${isItemCorrect ? 'text-green-600' : 'text-rose-600'}`}>
                                  Bạn chọn: {userAns ? (userAns.isTrue ? 'Đúng' : 'Sai') : 'Chưa trả lời'}
                                </span>
                              </div>
                              <div className="flex items-end sm:justify-end">
                                <span className="font-semibold text-gray-600">
                                  Đ/á đúng: {item.isTrue ? 'Đúng' : 'Sai'}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  }
                  
                  if (q.type === 'fill_blank' && q.fillBlankItems) {
                    let pairs = [];
                    try { pairs = JSON.parse(pAns) as {id: string, text: string}[]; } catch (e) {}
                    
                    let correctCount = 0;
                    q.fillBlankItems.forEach(item => {
                      const userAns = pairs.find(p => p.id === item.id);
                      if (userAns && item.acceptedAnswers?.some(a => a.trim().toLowerCase() === userAns.text.trim().toLowerCase())) {
                        correctCount++;
                      }
                    });
                    
                    isFullyCorrect = correctCount === q.fillBlankItems.length;
                    pointsEarned = (10 / q.fillBlankItems.length) * correctCount;
                    
                    return (
                      <div className="space-y-2">
                        {q.fillBlankItems.map((item, iIdx) => {
                          const userAns = pairs.find(p => p.id === item.id);
                          const isItemCorrect = userAns && item.acceptedAnswers?.some(a => a.trim().toLowerCase() === userAns.text.trim().toLowerCase());
                          
                          return (
                            <div key={item.id} className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm bg-white p-3 rounded-xl border border-gray-100 shadow-sm">
                              <div>
                                <span className="block text-xs font-bold text-gray-400 mb-1">{item.blankId}</span>
                                <span className={`font-semibold ${isItemCorrect ? 'text-green-600' : 'text-rose-600'}`}>
                                  Bạn nhập: {userAns?.text || 'Chưa trả lời'}
                                </span>
                              </div>
                              <div className="flex items-end sm:justify-end">
                                <span className="font-semibold text-gray-600">
                                  Đ/á đúng: {item.acceptedAnswers?.join(' hoặc ')}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  }
                  
                  if (q.type === 'matching' && q.matchingPairs) {
                    let pairs = [];
                    try { pairs = JSON.parse(pAns) as {left: string, right: string}[]; } catch (e) {}
                    
                    let correctCount = 0;
                    q.matchingPairs.forEach(item => {
                      const userAns = pairs.find(p => p.left === item.left);
                      if (userAns && userAns.right === item.right) correctCount++;
                    });
                    
                    isFullyCorrect = correctCount === q.matchingPairs.length;
                    pointsEarned = (10 / q.matchingPairs.length) * correctCount;
                    
                    return (
                      <div className="space-y-2">
                        {q.matchingPairs.map((item, iIdx) => {
                          const userAns = pairs.find(p => p.left === item.left);
                          const isItemCorrect = userAns && userAns.right === item.right;
                          const letter = String.fromCharCode(65 + iIdx);
                          
                          return (
                            <div key={item.id} className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm bg-white p-3 rounded-xl border border-gray-100 shadow-sm">
                              <div>
                                <span className="block text-xs font-bold text-gray-400 mb-1">{iIdx + 1}. {item.left}</span>
                                <span className={`font-semibold ${isItemCorrect ? 'text-green-600' : 'text-rose-600'}`}>
                                  Bạn ghép: {userAns?.right || 'Chưa ghép'}
                                </span>
                              </div>
                              <div className="flex items-end sm:justify-end">
                                <span className="font-semibold text-gray-600">
                                  Đ/á đúng: {item.right}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  }
                  
                  return null;
                };

                const detailsUI = renderDetails();
                // Ensure floating point issues don't show like 3.333333
                const roundedPoints = Math.round(pointsEarned * 100) / 100;

                return (
                  <div key={q.id || idx} className={`p-4 sm:p-5 rounded-2xl border-l-4 shadow-sm transition-all ${isFullyCorrect ? 'bg-green-50/50 border-green-400' : (roundedPoints > 0 ? 'bg-amber-50/50 border-amber-400' : 'bg-rose-50/50 border-rose-400')}`}>
                    <div className="flex justify-between items-start mb-3 gap-4">
                      <p className="font-bold text-gray-800 text-lg">
                        <span className="text-gray-400 mr-1">{idx + 1}.</span> {q.question}
                      </p>
                      <div className={`shrink-0 px-3 py-1 rounded-lg font-bold text-sm ${isFullyCorrect ? 'bg-green-100 text-green-700' : (roundedPoints > 0 ? 'bg-amber-100 text-amber-700' : 'bg-rose-100 text-rose-700')}`}>
                        {roundedPoints} / 10 điểm
                      </div>
                    </div>
                    {detailsUI}
                  </div>
                );
              })}
              </div>
            )}
            
            <div className="flex flex-col sm:flex-row gap-4 mt-8">
              <button 
                onClick={() => {
                  setScore(0);
                  scoreRef.current = 0;
                  setCurrentQuestionIdx(0);
                  setPlayerAnswers({});
                  setTimeLeft(questions[0]?.timeLimit || questionTimeLimit);
                  setGameState('playing');
                }}
                className="flex-1 py-4 bg-gradient-to-r from-orange-500 to-rose-500 hover:from-orange-600 hover:to-rose-600 text-white rounded-2xl font-bold text-lg transition-transform active:scale-95 shadow-lg"
              >
                Chơi lại
              </button>
              <button 
                onClick={() => {
                  navigate('/');
                }}
                className="flex-1 py-4 bg-gray-200 hover:bg-gray-300 text-gray-700 rounded-2xl font-bold text-lg transition-transform active:scale-95 shadow-lg"
              >
                Quay lại
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const currentQ = questions[currentQuestionIdx];

  return (
    <div className="h-[100svh] w-[100svw] overflow-hidden bg-orange-50 flex flex-col font-sans selection:bg-amber-200">
      {/* Header */}
      <header className="bg-amber-100/80 backdrop-blur-md px-4 py-3 shadow-sm flex justify-between items-center sticky top-0 z-10 border-b border-amber-200">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-gradient-to-br from-rose-500 to-orange-500 rounded-xl flex items-center justify-center shadow-inner">
            <span className="font-black text-white text-sm">{currentQuestionIdx + 1}/{questions.length}</span>
          </div>
        </div>
        
        <div className="flex items-center gap-2.5">
          {/* Sound toggle button */}
          <button
            onClick={() => setIsMusicMuted(prev => !prev)}
            className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm active:scale-95 ${
              isMusicMuted 
                ? 'bg-amber-200/50 text-amber-800 border-amber-300' 
                : 'bg-gradient-to-r from-amber-400 to-orange-400 text-slate-950 border-amber-500 shadow-amber-300/40'
            }`}
            title={isMusicMuted ? "Bật nhạc nền Bốc thăm" : "Tắt nhạc nền"}
          >
            {isMusicMuted ? (
              <>
                <VolumeX size={16} className="text-amber-700" />
                <span className="hidden sm:inline">Tắt nhạc</span>
              </>
            ) : (
              <>
                <Volume2 size={16} className="animate-pulse text-rose-700" />
                <span className="hidden sm:inline">Nhạc nền</span>
              </>
            )}
          </button>

          <div className="flex items-center gap-2 bg-gradient-to-r from-amber-200 to-orange-200 px-4 py-2 rounded-xl shadow-sm border border-amber-300/50">
            <Trophy size={18} className="text-orange-700 drop-shadow-sm" />
            <span className="font-black text-orange-900 text-lg">{Math.round(score * 100) / 100}</span>
          </div>
        </div>
      </header>

      {/* Timer Bar */}
      <div className="w-full h-2 bg-amber-100 relative overflow-hidden">
        <div 
          className={`absolute top-0 left-0 h-full transition-all duration-1000 ease-linear rounded-r-full ${timeLeft > 5 ? 'bg-gradient-to-r from-orange-400 to-rose-500' : 'bg-gradient-to-r from-red-500 to-rose-600 animate-pulse'}`}
          style={{ width: `${(timeLeft / questionTimeLimit) * 100}%` }}
        />
      </div>

      {/* Question Area */}
      <main className="flex-1 flex flex-col px-3 sm:px-6 lg:px-8 pb-3 sm:pb-4 pt-1 sm:pt-3 max-w-5xl xl:max-w-6xl 2xl:max-w-7xl mx-auto w-full overflow-hidden h-full min-h-0">
        <div className={`flex flex-col mb-2 sm:mb-3 md:mb-4 space-y-2 sm:space-y-3 min-h-0 shrink ${currentQ.imageUrl || currentQ.videoUrl ? "flex-1" : ""}`}>
          <div className="shrink-0 bg-white/95 backdrop-blur-sm rounded-2xl md:rounded-3xl shadow-lg hover:shadow-xl transition-shadow p-3.5 sm:p-5 md:p-6 lg:p-7 border-2 border-amber-200/80 relative overflow-y-auto flex flex-col justify-center max-h-[22vh] sm:max-h-[28vh] md:max-h-[35vh]">
            <div className="absolute top-0 left-0 w-full h-1.5 sm:h-2 bg-gradient-to-r from-rose-500 via-amber-500 to-emerald-500"></div>
            <h2 className="text-base sm:text-xl md:text-2xl lg:text-3xl font-black text-slate-800 text-center leading-snug md:leading-relaxed flex flex-col justify-center tracking-tight">
              <MathJax>{currentQ.question}</MathJax>
            </h2>
          </div>
          
          {currentQ.imageUrl && (
            <div className="flex-1 min-h-0 w-full max-h-[28vh] sm:max-h-[34vh] md:max-h-[40vh] rounded-2xl overflow-hidden shadow-md border-2 border-white bg-white flex justify-center relative group">
              <div className="absolute inset-0 bg-gradient-to-t from-black/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity"></div>
              <img src={getDirectMediaUrl(currentQ.imageUrl, 'image')} alt="Question media" className="w-full h-full object-contain transition-transform duration-500 group-hover:scale-[1.02]" referrerPolicy="no-referrer" />
            </div>
          )}
          
          {currentQ.audioUrl && (
            <div className="shrink-0 w-full bg-white p-3 sm:p-4 rounded-2xl md:rounded-3xl shadow-md border border-gray-100">
              <audio 
                controls 
                className="w-full h-10 sm:h-12"
                onPlay={() => {
                  bgMusic.current?.pause();
                }}
              >
                <source src={getDirectMediaUrl(currentQ.audioUrl, 'audio')} />
                Trình duyệt của bạn không hỗ trợ thẻ audio.
              </audio>
            </div>
          )}
          
          {currentQ.videoUrl && (
            <div className="flex-1 min-h-0 w-full rounded-2xl md:rounded-3xl overflow-hidden shadow-lg border-4 border-gray-900 flex justify-center bg-gray-900">
              <video 
                controls 
                className="w-full h-full object-contain"
                onPlay={() => {
                  bgMusic.current?.pause();
                }}
              >
                <source src={getDirectMediaUrl(currentQ.videoUrl, 'video')} />
                Trình duyệt của bạn không hỗ trợ thẻ video.
              </video>
            </div>
          )}
        </div>

        {/* Options */}
        {(!currentQ.type || currentQ.type === 'multiple_choice') && (
          <div className="flex-1 min-h-0 flex flex-col pb-1 overflow-y-auto">
            <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3.5 md:gap-4 lg:gap-5 content-start">
              {(['A', 'B', 'C', 'D'] as const).map((opt) => {
                if (!currentQ[`option${opt}` as keyof typeof currentQ]) return null;
                const isSelected = selectedAnswer === opt;
                const isCorrect = currentQ.correctAnswer === opt;
                
                const THEMES: Record<string, {
                  baseBg: string;
                  baseBorder: string;
                  badge: string;
                  selectedBg: string;
                  selectedBorder: string;
                  selectedBadge: string;
                  ringColor: string;
                }> = {
                  A: {
                    baseBg: 'bg-rose-50/90 hover:bg-rose-100 text-rose-950',
                    baseBorder: 'border-rose-300 hover:border-rose-400 border-b-rose-400 hover:border-b-rose-500',
                    badge: 'bg-gradient-to-br from-rose-500 to-red-600 text-white shadow-sm shadow-rose-500/30',
                    selectedBg: 'bg-gradient-to-r from-rose-500 to-red-600 text-white',
                    selectedBorder: 'border-red-700 border-b-red-900',
                    selectedBadge: 'bg-white text-rose-600 shadow-md',
                    ringColor: 'ring-rose-200',
                  },
                  B: {
                    baseBg: 'bg-sky-50/90 hover:bg-sky-100 text-sky-950',
                    baseBorder: 'border-sky-300 hover:border-sky-400 border-b-sky-400 hover:border-b-sky-500',
                    badge: 'bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-sm shadow-blue-500/30',
                    selectedBg: 'bg-gradient-to-r from-blue-500 to-indigo-600 text-white',
                    selectedBorder: 'border-indigo-700 border-b-indigo-900',
                    selectedBadge: 'bg-white text-blue-600 shadow-md',
                    ringColor: 'ring-sky-200',
                  },
                  C: {
                    baseBg: 'bg-amber-50/90 hover:bg-amber-100 text-amber-950',
                    baseBorder: 'border-amber-300 hover:border-amber-400 border-b-amber-400 hover:border-b-amber-500',
                    badge: 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/30',
                    selectedBg: 'bg-gradient-to-r from-amber-500 to-orange-500 text-white',
                    selectedBorder: 'border-orange-700 border-b-orange-900',
                    selectedBadge: 'bg-white text-amber-600 shadow-md',
                    ringColor: 'ring-amber-200',
                  },
                  D: {
                    baseBg: 'bg-emerald-50/90 hover:bg-emerald-100 text-emerald-950',
                    baseBorder: 'border-emerald-300 hover:border-emerald-400 border-b-emerald-400 hover:border-b-emerald-500',
                    badge: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/30',
                    selectedBg: 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white',
                    selectedBorder: 'border-teal-700 border-b-teal-900',
                    selectedBadge: 'bg-white text-emerald-600 shadow-md',
                    ringColor: 'ring-emerald-200',
                  },
                };

                const theme = THEMES[opt] || THEMES.A;
                let btnClass = "group relative p-3 sm:p-4 md:p-5 lg:p-6 rounded-2xl md:rounded-3xl border-2 border-b-[5px] md:border-b-[6px] text-left transition-all duration-150 transform flex items-center justify-between shadow-sm ";
                let badgeClass = "w-10 h-10 sm:w-12 sm:h-12 md:w-14 md:h-14 rounded-xl sm:rounded-2xl flex items-center justify-center mr-3 sm:mr-4 md:mr-5 font-black text-lg sm:text-xl md:text-2xl shrink-0 transition-transform group-hover:scale-105 ";
                
                if (!isAnswerChecked) {
                  if (isSelected) {
                    btnClass += `${theme.selectedBg} ${theme.selectedBorder} shadow-lg ring-4 ${theme.ringColor} scale-[1.01] -translate-y-0.5 `;
                    badgeClass += theme.selectedBadge;
                  } else {
                    btnClass += `${theme.baseBg} ${theme.baseBorder} hover:-translate-y-1 hover:shadow-md active:translate-y-0.5 active:border-b-2 cursor-pointer `;
                    badgeClass += theme.badge;
                  }
                } else {
                  if (shouldHideAnswers) {
                    if (isSelected) {
                      btnClass += `${theme.selectedBg} ${theme.selectedBorder} shadow-lg ring-4 ${theme.ringColor} `;
                      badgeClass += theme.selectedBadge;
                    } else {
                      btnClass += "bg-gray-100/70 border-gray-200 border-b-gray-300 text-gray-400 opacity-40 scale-98 cursor-default ";
                      badgeClass += "bg-gray-200 text-gray-500";
                    }
                  } else {
                    if (isSelected && isCorrect) {
                      btnClass += "bg-gradient-to-r from-emerald-500 to-green-600 border-green-700 border-b-green-900 text-white shadow-xl ring-4 ring-green-200 scale-[1.02] ";
                      badgeClass += "bg-white text-emerald-600";
                    } else if (isSelected && !isCorrect) {
                      btnClass += "bg-gradient-to-r from-rose-600 to-red-700 border-red-800 border-b-red-950 text-white shadow-inner opacity-95 ";
                      badgeClass += "bg-white text-rose-600";
                    } else if (!isSelected && isCorrect) {
                      btnClass += "bg-emerald-50 border-emerald-400 border-b-emerald-600 text-emerald-950 ring-2 ring-emerald-300 ";
                      badgeClass += "bg-emerald-600 text-white";
                    } else {
                      btnClass += "bg-gray-100/70 border-gray-200 border-b-gray-300 text-gray-400 opacity-40 scale-98 cursor-default ";
                      badgeClass += "bg-gray-200 text-gray-500";
                    }
                  }
                }

                return (
                  <button
                    key={opt}
                    onClick={() => {
                      if (!isAnswerChecked) setSelectedAnswer(opt);
                    }}
                    disabled={isAnswerChecked}
                    className={btnClass}
                  >
                    <div className="flex items-center flex-1 min-w-0">
                      <span className={badgeClass}>
                        {opt}
                      </span>
                      <div className="flex-1 flex flex-col items-start min-w-0 pr-4">
                        <span className="text-base sm:text-lg md:text-xl lg:text-2xl font-bold leading-snug md:leading-normal">
                          <MathJax>{String(currentQ[`option${opt}` as keyof typeof currentQ] || '')}</MathJax>
                        </span>
                        {currentQ[`option${opt}ImageUrl` as keyof typeof currentQ] && (
                          <div className="mt-2 w-full max-h-36 rounded-xl overflow-hidden flex items-center justify-start bg-white/60 p-1.5 border border-black/10">
                            <img 
                              src={getDirectMediaUrl(String(currentQ[`option${opt}ImageUrl` as keyof typeof currentQ]), 'image')} 
                              alt={`Option ${opt}`} 
                              className="max-w-full max-h-32 object-contain rounded"
                              referrerPolicy="no-referrer"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                    
                    {!shouldHideAnswers && isAnswerChecked && isSelected && isCorrect && (
                      <div className="ml-2 w-8 h-8 sm:w-10 sm:h-10 bg-white rounded-full flex items-center justify-center shadow-md shrink-0 animate-bounce">
                        <CheckCircle2 className="text-green-500 w-6 h-6 sm:w-7 sm:h-7" />
                      </div>
                    )}
                    {!shouldHideAnswers && isAnswerChecked && isSelected && !isCorrect && (
                      <div className="ml-2 w-8 h-8 sm:w-10 sm:h-10 bg-white rounded-full flex items-center justify-center shadow-md shrink-0">
                        <XCircle className="text-rose-500 w-6 h-6 sm:w-7 sm:h-7" />
                      </div>
                    )}
                    {shouldHideAnswers && isAnswerChecked && isSelected && (
                      <div className="ml-2 w-8 h-8 sm:w-10 sm:h-10 bg-white rounded-full flex items-center justify-center shadow-md shrink-0 animate-pulse">
                        <CheckCircle2 className="text-orange-500 w-6 h-6 sm:w-7 sm:h-7" />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
            {!isAnswerChecked && (
              <button
                onClick={() => {
                  if (!selectedAnswer) {
                    toast.error('Vui lòng chọn một đáp án.');
                    return;
                  }
                  handleAnswer(selectedAnswer);
                }}
                disabled={isAnswerChecked}
                className="w-full py-3.5 sm:py-4 md:py-5 mt-3 sm:mt-4 bg-gradient-to-r from-orange-500 via-rose-500 to-pink-500 hover:from-orange-600 hover:to-rose-600 disabled:from-gray-300 disabled:to-gray-400 text-white rounded-2xl md:rounded-3xl font-black text-base sm:text-lg md:text-xl transition-all shadow-lg hover:shadow-xl active:scale-[0.98]"
              >
                Gửi câu trả lời
              </button>
            )}
          </div>
        )}
                    

        {currentQ.type === 'true_false' && (
          <>
            {(() => {
              const items = currentQ.trueFalseItems && currentQ.trueFalseItems.length > 0 
                ? currentQ.trueFalseItems.map(item => ({ id: item.id, text: item.text, isTrue: item.isTrue }))
                : currentQ.matchingPairs && currentQ.matchingPairs.length > 0
                ? currentQ.matchingPairs.map(pair => ({ id: pair.id || pair.left, text: pair.left, isTrue: pair.right === 'Đúng' }))
                : [];
                
              if (items.length === 0) return null;

              return (
                <div className="flex-1 min-h-0 flex flex-col pb-1 overflow-y-auto">
                  <div className="bg-white/95 backdrop-blur-sm rounded-2xl md:rounded-3xl border-2 border-amber-200/90 overflow-hidden shadow-lg">
                    <table className="w-full">
                      <thead className="bg-gradient-to-r from-amber-100/90 via-orange-100/80 to-amber-100/90 border-b border-amber-200">
                        <tr>
                          <th className="px-3.5 sm:px-5 py-3 sm:py-3.5 text-left text-xs sm:text-sm md:text-base font-black text-slate-800 uppercase tracking-wider">
                            Ý kiến / Nội dung phát biểu
                          </th>
                          <th className="px-2 sm:px-3 py-3 sm:py-3.5 text-center text-xs sm:text-sm md:text-base font-black text-emerald-800 w-24 sm:w-32 uppercase tracking-wider">
                            Đúng
                          </th>
                          <th className="px-2 sm:px-3 py-3 sm:py-3.5 text-center text-xs sm:text-sm md:text-base font-black text-rose-800 w-24 sm:w-32 uppercase tracking-wider">
                            Sai
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-amber-100">
                        {items.map((item, idx) => {
                          const currentAns = JSON.parse(complexAnswer || '[]').find((a: any) => a.id === item.id);
                          const isChecked = isAnswerChecked;
                          const isItemCorrect = isChecked ? currentAns?.isTrue === item.isTrue : null;
                          const isTrueChosen = currentAns?.isTrue === true;
                          const isFalseChosen = currentAns?.isTrue === false;
                          
                          return (
                            <tr key={item.id} className={`${shouldHideAnswers && isChecked ? 'bg-orange-50/70' : !shouldHideAnswers && isChecked && isItemCorrect ? 'bg-emerald-50/80' : !shouldHideAnswers && isChecked && isItemCorrect === false ? 'bg-rose-50/80' : 'hover:bg-amber-50/40'} transition-colors`}>
                              <td className="px-3.5 sm:px-5 py-3 sm:py-4 text-sm sm:text-base md:text-lg lg:text-xl font-bold text-slate-800 leading-snug">
                                <span className="inline-block w-6 text-amber-600 font-black">{idx + 1}.</span> {item.text}
                              </td>
                              <td className="px-2 sm:px-3 py-3 sm:py-4 text-center align-middle">
                                <button
                                  type="button"
                                  disabled={isChecked}
                                  onClick={() => {
                                    if (isChecked) return;
                                    const prev = JSON.parse(complexAnswer || '[]');
                                    const newAns = prev.filter((a: any) => a.id !== item.id);
                                    newAns.push({ id: item.id, isTrue: true });
                                    setComplexAnswer(JSON.stringify(newAns));
                                  }}
                                  className={`w-full max-w-[100px] py-2 sm:py-2.5 px-2 rounded-xl text-xs sm:text-sm md:text-base font-black border-2 transition-all cursor-pointer disabled:cursor-default ${
                                    isTrueChosen
                                      ? 'bg-emerald-600 border-emerald-700 text-white shadow-md ring-2 ring-emerald-300 scale-105'
                                      : 'bg-emerald-50/80 hover:bg-emerald-100 border-emerald-300 text-emerald-800'
                                  }`}
                                >
                                  ✓ Đúng
                                </button>
                              </td>
                              <td className="px-2 sm:px-3 py-3 sm:py-4 text-center align-middle">
                                <button
                                  type="button"
                                  disabled={isChecked}
                                  onClick={() => {
                                    if (isChecked) return;
                                    const prev = JSON.parse(complexAnswer || '[]');
                                    const newAns = prev.filter((a: any) => a.id !== item.id);
                                    newAns.push({ id: item.id, isTrue: false });
                                    setComplexAnswer(JSON.stringify(newAns));
                                  }}
                                  className={`w-full max-w-[100px] py-2 sm:py-2.5 px-2 rounded-xl text-xs sm:text-sm md:text-base font-black border-2 transition-all cursor-pointer disabled:cursor-default ${
                                    isFalseChosen
                                      ? 'bg-rose-600 border-rose-700 text-white shadow-md ring-2 ring-rose-300 scale-105'
                                      : 'bg-rose-50/80 hover:bg-rose-100 border-rose-300 text-rose-800'
                                  }`}
                                >
                                  ✕ Sai
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {!isAnswerChecked && (
                    <button
                      onClick={() => {
                        const parsed = JSON.parse(complexAnswer || '[]');
                        if (parsed.length < items.length) {
                          toast.error('Vui lòng chọn Đúng/Sai cho tất cả các ý.');
                          return;
                        }
                        handleAnswer(complexAnswer || '[]');
                      }}
                      disabled={isAnswerChecked}
                      className="w-full py-3.5 sm:py-4 md:py-5 mt-3 sm:mt-4 bg-gradient-to-r from-orange-500 via-rose-500 to-pink-500 hover:from-orange-600 hover:to-rose-600 disabled:from-gray-300 disabled:to-gray-400 text-white rounded-2xl md:rounded-3xl font-black text-base sm:text-lg md:text-xl transition-all shadow-lg hover:shadow-xl active:scale-[0.98] shrink-0"
                    >
                      Gửi câu trả lời
                    </button>
                  )}
                </div>
              );
            })()}
          </>
        )}

        {currentQ.type === 'short_answer' && (
          <div className="flex-1 min-h-0 flex flex-col gap-2.5 pb-1 overflow-y-auto">
            <input
              type="text"
              value={shortAnswerText}
              onChange={e => setShortAnswerText(e.target.value)}
              disabled={isAnswerChecked}
              placeholder="Nhập câu trả lời của bạn..."
              className="w-full p-3.5 sm:p-4 md:p-5 rounded-2xl md:rounded-3xl border-2 border-amber-300 focus:border-rose-500 focus:ring-4 focus:ring-rose-200/60 outline-none text-base sm:text-lg md:text-xl font-bold bg-white shadow-md text-slate-800 placeholder:text-gray-400 transition-all"
              onKeyDown={e => e.key === 'Enter' && handleAnswer(shortAnswerText)}
            />
            <button
              onClick={() => {
                if (!shortAnswerText.trim()) {
                  toast.error('Vui lòng nhập câu trả lời.');
                  return;
                }
                handleAnswer(shortAnswerText);
              }}
              disabled={isAnswerChecked}
              className="w-full py-3.5 sm:py-4 md:py-5 bg-gradient-to-r from-orange-500 via-rose-500 to-pink-500 hover:from-orange-600 hover:to-rose-600 disabled:from-gray-300 disabled:to-gray-400 text-white rounded-2xl md:rounded-3xl font-black text-base sm:text-lg md:text-xl transition-all shadow-lg hover:shadow-xl active:scale-[0.98]"
            >
              Gửi câu trả lời
            </button>
            {isAnswerChecked && (
              <div className={`mt-4 p-4 sm:p-5 rounded-2xl md:rounded-3xl border-2 flex items-center justify-center gap-3 shadow-md ${
                shouldHideAnswers
                  ? 'bg-orange-50 border-orange-300 text-orange-900'
                  : shortAnswerText.trim().toLowerCase() === (currentQ.correctAnswer || '').trim().toLowerCase()
                  ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                  : 'bg-rose-50 border-rose-400 text-rose-900'
              }`}>
                {shouldHideAnswers ? (
                  <>
                    <CheckCircle2 className="w-7 h-7 text-orange-500 shrink-0" />
                    <h4 className="font-extrabold text-base sm:text-lg">Đã ghi nhận câu trả lời!</h4>
                  </>
                ) : shortAnswerText.trim().toLowerCase() === (currentQ.correctAnswer || '').trim().toLowerCase() ? (
                  <>
                    <CheckCircle2 className="w-7 h-7 text-emerald-600 shrink-0" />
                    <h4 className="font-extrabold text-base sm:text-lg">Tuyệt vời! Bạn trả lời chính xác (+10 điểm)</h4>
                  </>
                ) : (
                  <>
                    <XCircle className="w-7 h-7 text-rose-600 shrink-0" />
                    <h4 className="font-extrabold text-base sm:text-lg">Đã ghi nhận câu trả lời!</h4>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {currentQ.type === 'fill_blank' && (
          <div className="flex-1 min-h-0 flex flex-col gap-2 pb-1 overflow-y-auto">
            {currentQ.fillBlankItems && currentQ.fillBlankItems.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 md:gap-5">
                {currentQ.fillBlankItems.map((item, idx) => {
                  const currentAns = JSON.parse(complexAnswer || '[]').find((a: any) => a.id === item.id);
                  const isChecked = isAnswerChecked;
                  const isItemCorrect = isChecked ? item.acceptedAnswers?.some(a => a.trim().toLowerCase() === (currentAns?.text || '').trim().toLowerCase()) : null;
                  
                  return (
                    <div key={item.id} className={`p-3.5 sm:p-4 md:p-5 bg-white/95 rounded-2xl md:rounded-3xl border-2 shadow-md transition-all ${shouldHideAnswers && isChecked ? 'border-orange-400 bg-orange-50/80' : !shouldHideAnswers && isChecked && isItemCorrect ? 'border-emerald-500 bg-emerald-50/80' : !shouldHideAnswers && isChecked && !isItemCorrect ? 'border-rose-400 bg-rose-50/80' : 'border-amber-200'}`}>
                      <div className="font-black text-sm sm:text-base md:text-lg text-slate-800 mb-1.5 flex items-center justify-between">
                        <span>Chỗ trống: {item.blankId}</span>
                        {isChecked && !shouldHideAnswers && isItemCorrect && (
                          <span className="text-emerald-600 text-xs font-black">✓ Đúng</span>
                        )}
                      </div>
                      <input
                        type="text"
                        value={currentAns?.text || ''}
                        onChange={(e) => {
                          if (isChecked) return;
                          const prev = JSON.parse(complexAnswer || '[]');
                          const newAns = prev.filter((a: any) => a.id !== item.id);
                          newAns.push({ id: item.id, text: e.target.value });
                          setComplexAnswer(JSON.stringify(newAns));
                        }}
                        disabled={isChecked}
                        placeholder="Nhập đáp án..."
                        className="w-full p-2.5 sm:p-3 md:p-3.5 text-base sm:text-lg font-bold rounded-xl md:rounded-2xl border-2 border-gray-200 focus:border-amber-500 focus:ring-4 focus:ring-amber-200/50 outline-none transition-all bg-white"
                      />
                    </div>
                  );
                })}
              </div>
            ) : currentQ.matchingPairs && currentQ.matchingPairs.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 md:gap-5">
                {currentQ.matchingPairs.map((pair, idx) => {
                  const currentAns = JSON.parse(complexAnswer || '[]').find((a: any) => a.left === pair.left);
                  const isChecked = isAnswerChecked;
                  const isItemCorrect = isChecked ? (currentAns?.right || '').trim().toLowerCase() === pair.right.trim().toLowerCase() : null;
                  
                  return (
                    <div key={pair.id} className={`p-3.5 sm:p-4 md:p-5 bg-white/95 rounded-2xl md:rounded-3xl border-2 shadow-md transition-all ${shouldHideAnswers && isChecked ? 'border-orange-400 bg-orange-50/80' : !shouldHideAnswers && isChecked && isItemCorrect ? 'border-emerald-500 bg-emerald-50/80' : !shouldHideAnswers && isChecked && !isItemCorrect ? 'border-rose-400 bg-rose-50/80' : 'border-amber-200'}`}>
                      <div className="font-black text-sm sm:text-base md:text-lg text-slate-800 mb-1.5">{pair.left}</div>
                      <input
                        type="text"
                        value={currentAns?.right || ''}
                        onChange={(e) => {
                          if (isChecked) return;
                          const prev = JSON.parse(complexAnswer || '[]');
                          const newAns = prev.filter((a: any) => a.left !== pair.left);
                          newAns.push({ left: pair.left, right: e.target.value });
                          setComplexAnswer(JSON.stringify(newAns));
                        }}
                        disabled={isChecked}
                        placeholder="Nhập đáp án..."
                        className="w-full p-2.5 sm:p-3 md:p-3.5 text-base sm:text-lg font-bold rounded-xl md:rounded-2xl border-2 border-gray-200 focus:border-amber-500 focus:ring-4 focus:ring-amber-200/50 outline-none transition-all bg-white"
                      />
                    </div>
                  );
                })}
              </div>
            ) : (
              // Legacy fill_blank single string
              <>
                <input
                  type="text"
                  value={shortAnswerText}
                  onChange={e => {
                    setShortAnswerText(e.target.value);
                    setComplexAnswer(e.target.value);
                  }}
                  disabled={isAnswerChecked}
                  placeholder="Nhập câu trả lời..."
                  className="w-full p-3.5 sm:p-4 md:p-5 rounded-2xl md:rounded-3xl border-2 border-amber-300 focus:border-rose-500 focus:ring-4 focus:ring-rose-200/60 outline-none text-base sm:text-lg md:text-xl font-bold bg-white shadow-md text-slate-800"
                  onKeyDown={e => e.key === 'Enter' && handleAnswer(shortAnswerText)}
                />
                {isAnswerChecked && (
                  <div className={`mt-4 p-4 sm:p-5 rounded-2xl md:rounded-3xl border-2 flex items-center justify-center gap-3 shadow-md ${
                    shouldHideAnswers
                      ? 'bg-orange-50 border-orange-300 text-orange-900'
                      : shortAnswerText.trim().toLowerCase() === (currentQ.correctAnswer || '').trim().toLowerCase()
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                      : 'bg-rose-50 border-rose-400 text-rose-900'
                  }`}>
                    {shouldHideAnswers ? (
                      <>
                        <CheckCircle2 className="w-7 h-7 text-orange-500 shrink-0" />
                        <h4 className="font-extrabold text-base sm:text-lg">Đã ghi nhận câu trả lời!</h4>
                      </>
                    ) : shortAnswerText.trim().toLowerCase() === (currentQ.correctAnswer || '').trim().toLowerCase() ? (
                      <>
                        <CheckCircle2 className="w-7 h-7 text-emerald-600 shrink-0" />
                        <h4 className="font-extrabold text-base sm:text-lg">Tuyệt vời! Bạn trả lời chính xác (+10 điểm)</h4>
                      </>
                    ) : (
                      <>
                        <XCircle className="w-7 h-7 text-rose-600 shrink-0" />
                        <h4 className="font-extrabold text-base sm:text-lg">Đã ghi nhận câu trả lời!</h4>
                      </>
                    )}
                  </div>
                )}
              </>
            )}
            
            {(!isAnswerChecked) && (
              <button
                onClick={() => {
                  if (currentQ.fillBlankItems && currentQ.fillBlankItems.length > 0) {
                    const parsed = JSON.parse(complexAnswer || '[]');
                    const allFilled = currentQ.fillBlankItems.every(i => parsed.find(a => a.id === i.id)?.text?.trim());
                    if (!allFilled || parsed.length < currentQ.fillBlankItems.length) {
                      toast.error('Vui lòng điền đầy đủ các chỗ trống.');
                      return;
                    }
                    handleAnswer(complexAnswer || '[]');
                  } else if (currentQ.matchingPairs && currentQ.matchingPairs.length > 0) {
                    const parsed = JSON.parse(complexAnswer || '[]');
                    const allFilled = currentQ.matchingPairs.every(p => parsed.find(a => a.left === p.left)?.right?.trim());
                    if (!allFilled || parsed.length < currentQ.matchingPairs.length) {
                      toast.error('Vui lòng điền đầy đủ các chỗ trống.');
                      return;
                    }
                    handleAnswer(complexAnswer || '[]');
                  } else {
                    if (!shortAnswerText.trim()) {
                      toast.error('Vui lòng nhập câu trả lời.');
                      return;
                    }
                    handleAnswer(shortAnswerText);
                  }
                }}
                disabled={isAnswerChecked}
                className="shrink-0 w-full py-3.5 sm:py-4 md:py-5 mt-3 sm:mt-4 bg-gradient-to-r from-orange-500 via-rose-500 to-pink-500 hover:from-orange-600 hover:to-rose-600 disabled:from-gray-300 disabled:to-gray-400 text-white rounded-2xl md:rounded-3xl font-black text-base sm:text-lg md:text-xl transition-all shadow-lg hover:shadow-xl active:scale-[0.98]"
              >
                Gửi câu trả lời
              </button>
            )}
          </div>
        )}

        {currentQ.type === 'matching' && (
          <MatchingQuestionView
            currentQ={currentQ}
            shuffledRight={shuffledRight}
            matchingPairs={matchingPairs}
            onChange={(newPairs) => {
              setMatchingPairs(newPairs);
              answersRef.current.matchingPairs = newPairs;
            }}
            onSubmit={() => {
              handleAnswer(JSON.stringify(matchingPairs));
            }}
            isAnswerChecked={isAnswerChecked}
          />
        )}

      </main>
    </div>
  );
}
