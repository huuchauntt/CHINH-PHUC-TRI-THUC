import toast from 'react-hot-toast';
import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, BellRing, CheckCircle2, XCircle, Trophy, Clock, BrainCircuit, KeyRound, Send } from 'lucide-react';
import { api } from '../services/api';
import { generateQuestions } from '../services/gemini';
import { Question, Session, Class } from '../types';
import { getDirectMediaUrl } from '../lib/utils';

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
    
    // Fun background music
    bgMusic.current = new Audio('https://assets.mixkit.co/music/preview/mixkit-funny-times-654.mp3');
    bgMusic.current.loop = true;
    bgMusic.current.volume = 0.15; // Low volume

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

  // Background music control
  useEffect(() => {
    if (gameState === 'playing') {
      const currentQ = questions[currentQuestionIdx];
      const hasMedia = currentQ?.audioUrl || currentQ?.videoUrl;

      if (hasMedia) {
        bgMusic.current?.pause();
      } else {
        bgMusic.current?.play().catch(e => console.log("Autoplay blocked or error:", e));
      }
    } else {
      bgMusic.current?.pause();
      if (bgMusic.current) bgMusic.current.currentTime = 0;
    }

    return () => {
      bgMusic.current?.pause();
    };
  }, [gameState, currentQuestionIdx, questions]);

  // Preload next question image
  useEffect(() => {
    const nextQ = questions[currentQuestionIdx + 1];
    if (nextQ?.imageUrl) {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = getDirectMediaUrl(nextQ.imageUrl, 'image');
    }
  }, [currentQuestionIdx, questions]);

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
        <div className="flex items-center gap-2 bg-gradient-to-r from-amber-200 to-orange-200 px-4 py-2 rounded-xl shadow-sm border border-amber-300/50">
          <Trophy size={18} className="text-orange-700 drop-shadow-sm" />
          <span className="font-black text-orange-900 text-lg">{Math.round(score * 100) / 100}</span>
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
      <main className="flex-1 flex flex-col px-2 pb-2 pt-1 max-w-4xl mx-auto w-full overflow-hidden h-full min-h-0">
        <div className={`flex flex-col mb-2 space-y-2 min-h-0 shrink ${currentQ.imageUrl || currentQ.videoUrl ? "flex-1" : ""}`}>
          <div className="shrink-0 bg-white rounded-xl shadow-md p-2 border border-amber-100 relative overflow-y-auto flex flex-col justify-center max-h-[15vh]">
            <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-rose-500 via-orange-500 to-amber-500"></div>
            <h2 className="text-[clamp(0.9rem,2.5vh,1.25rem)] font-bold text-gray-800 text-center leading-snug flex flex-col justify-center">
              {currentQ.question}
            </h2>
          </div>
          
          {currentQ.imageUrl && (
            <div className="flex-1 min-h-0 w-full max-h-[35vh] rounded-xl overflow-hidden shadow-sm border-2 border-white bg-white flex justify-center relative group">
              <div className="absolute inset-0 bg-gradient-to-t from-black/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity"></div>
              <img src={getDirectMediaUrl(currentQ.imageUrl, 'image')} alt="Question media" className="w-full h-full object-contain transition-transform duration-500 group-hover:scale-[1.02]" referrerPolicy="no-referrer" />
            </div>
          )}
          
          {currentQ.audioUrl && (
            <div className="shrink-0 w-full bg-white p-3 sm:p-4 rounded-3xl shadow-lg border border-gray-100">
              <audio controls className="w-full h-10 sm:h-12">
                <source src={getDirectMediaUrl(currentQ.audioUrl, 'audio')} />
                Trình duyệt của bạn không hỗ trợ thẻ audio.
              </audio>
            </div>
          )}
          
          {currentQ.videoUrl && (
            <div className="flex-1 min-h-0 w-full rounded-3xl overflow-hidden shadow-lg border-4 border-gray-900 flex justify-center bg-gray-900">
              <video controls className="w-full h-full object-contain">
                <source src={getDirectMediaUrl(currentQ.videoUrl, 'video')} />
                Trình duyệt của bạn không hỗ trợ thẻ video.
              </video>
            </div>
          )}
        </div>

        {/* Options */}
        {(!currentQ.type || currentQ.type === 'multiple_choice') && (
          <div className="flex-1 min-h-0 flex flex-col pb-1 overflow-y-auto">
            <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2 content-start">
              {(['A', 'B', 'C', 'D'] as const).map((opt) => {
                if (!currentQ[`option${opt}` as keyof typeof currentQ]) return null;
                const isSelected = selectedAnswer === opt;
                const isCorrect = currentQ.correctAnswer === opt;
                
                let btnClass = "relative p-2 rounded-xl border-b-[3px] text-left font-bold text-[clamp(0.85rem,2vh,1rem)] transition-all duration-200 transform ";
                
                if (!isAnswerChecked) {
                  btnClass += isSelected 
                    ? "bg-orange-100 border-orange-400 text-orange-800 shadow-md "
                    : "bg-white border-orange-200 text-gray-700 hover:-translate-y-1 hover:border-orange-400 hover:shadow-lg active:translate-y-0 active:border-b-0 active:mt-1";
                } else {
                  if (shouldHideAnswers) {
                    btnClass += isSelected
                      ? "bg-orange-100 border-orange-400 text-orange-800 shadow-md"
                      : "bg-gray-100 border-gray-200 text-gray-400 opacity-50 scale-95";
                  } else {
                    if (isSelected && isCorrect) {
                      btnClass += "bg-green-500 border-green-700 text-white shadow-lg scale-[1.02]";
                    } else if (isSelected && !isCorrect) {
                      btnClass += "bg-rose-500 border-rose-700 text-white shadow-inner opacity-90";
                    } else {
                      btnClass += "bg-gray-100 border-gray-200 text-gray-400 opacity-50 scale-95";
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
                    <div className="flex items-center">
                      <span className={`w-10 h-10 rounded-xl flex items-center justify-center mr-4 font-black text-xl shadow-sm ${
                        shouldHideAnswers && isSelected ? 'bg-orange-500 text-white' :
                        shouldHideAnswers && !isSelected ? 'bg-gray-100 text-gray-500' :
                        isAnswerChecked && isSelected && isCorrect ? 'bg-white/20 text-white' : 
                        isAnswerChecked && isSelected && !isCorrect ? 'bg-white/20 text-white' : 
                        isSelected && !isAnswerChecked ? 'bg-orange-500 text-white' :
                        'bg-gray-100 text-gray-500'
                      }`}>
                        {opt}
                      </span>
                      <span className="flex-1 leading-tight">{String(currentQ[`option${opt}` as keyof typeof currentQ] || '')}</span>
                      
                      {!shouldHideAnswers && isAnswerChecked && isSelected && isCorrect && (
                        <div className="absolute right-4 w-8 h-8 bg-white rounded-full flex items-center justify-center shadow-sm animate-bounce">
                          <CheckCircle2 className="text-green-500" size={24} />
                        </div>
                      )}
                      {!shouldHideAnswers && isAnswerChecked && isSelected && !isCorrect && (
                        <div className="absolute right-4 w-8 h-8 bg-white rounded-full flex items-center justify-center shadow-sm">
                          <XCircle className="text-rose-500" size={24} />
                        </div>
                      )}
                      {shouldHideAnswers && isAnswerChecked && isSelected && (
                        <div className="absolute right-4 w-8 h-8 bg-white rounded-full flex items-center justify-center shadow-sm animate-pulse">
                          <CheckCircle2 className="text-orange-500" size={24} />
                        </div>
                      )}
                    </div>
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
                className="w-full py-3 sm:py-4 mt-2 bg-gradient-to-r from-orange-500 to-rose-500 hover:from-orange-600 hover:to-rose-600 disabled:from-gray-300 disabled:to-gray-400 text-white rounded-2xl font-bold text-lg transition-all shadow-lg active:scale-95"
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
                  <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
                    <table className="w-full">
                      <thead className="bg-orange-50 border-b border-gray-200">
                        <tr>
                          <th className="px-3 py-2 text-left text-[clamp(0.8rem,1.8vh,0.9rem)] font-bold text-gray-700">Nội dung</th>
                          <th className="px-2 py-2 text-center text-[clamp(0.8rem,1.8vh,0.9rem)] font-bold text-gray-700 w-16">Đúng</th>
                          <th className="px-2 py-2 text-center text-[clamp(0.8rem,1.8vh,0.9rem)] font-bold text-gray-700 w-16">Sai</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {items.map((item, idx) => {
                          const currentAns = JSON.parse(complexAnswer || '[]').find((a: any) => a.id === item.id);
                          const isChecked = isAnswerChecked;
                          const isItemCorrect = isChecked ? currentAns?.isTrue === item.isTrue : null;
                          
                          return (
                            <tr key={item.id} className={`${shouldHideAnswers && isChecked ? 'bg-orange-50' : !shouldHideAnswers && isChecked && isItemCorrect ? 'bg-green-50' : !shouldHideAnswers && isChecked && isItemCorrect === false ? 'bg-rose-50' : 'hover:bg-gray-50'} transition-colors`}>
                              <td className="px-3 py-2.5 text-[clamp(0.85rem,2vh,1rem)] font-medium text-gray-800">
                                {idx + 1}. {item.text}
                              </td>
                              <td className="px-2 py-2.5 align-middle relative">
                                <label className="flex items-center justify-center w-full h-full cursor-pointer">
                                  <input
                                    type="radio"
                                    name={`tf-${item.id}`}
                                    checked={currentAns?.isTrue === true}
                                    disabled={isChecked}
                                    onChange={() => {
                                      if (isChecked) return;
                                      const prev = JSON.parse(complexAnswer || '[]');
                                      const newAns = prev.filter((a: any) => a.id !== item.id);
                                      newAns.push({ id: item.id, isTrue: true });
                                      setComplexAnswer(JSON.stringify(newAns));
                                    }}
                                    className="w-5 h-5 sm:w-6 sm:h-6 text-orange-500 bg-gray-100 border-gray-300 focus:ring-orange-500 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                  />
                                  
                                </label>
                              </td>
                              <td className="px-2 py-2.5 align-middle relative">
                                <label className="flex items-center justify-center w-full h-full cursor-pointer">
                                  <input
                                    type="radio"
                                    name={`tf-${item.id}`}
                                    checked={currentAns?.isTrue === false}
                                    disabled={isChecked}
                                    onChange={() => {
                                      if (isChecked) return;
                                      const prev = JSON.parse(complexAnswer || '[]');
                                      const newAns = prev.filter((a: any) => a.id !== item.id);
                                      newAns.push({ id: item.id, isTrue: false });
                                      setComplexAnswer(JSON.stringify(newAns));
                                    }}
                                    className="w-5 h-5 sm:w-6 sm:h-6 text-orange-500 bg-gray-100 border-gray-300 focus:ring-orange-500 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                  />
                                  
                                </label>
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
                      className="w-full py-3 sm:py-4 mt-2 bg-gradient-to-r from-orange-500 to-rose-500 hover:from-orange-600 hover:to-rose-600 disabled:from-gray-300 disabled:to-gray-400 text-white rounded-2xl font-bold text-lg transition-all shadow-lg active:scale-95 shrink-0"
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
          <div className="flex-1 min-h-0 flex flex-col gap-1.5 pb-1 overflow-y-auto">
            <input
              type="text"
              value={shortAnswerText}
              onChange={e => setShortAnswerText(e.target.value)}
              disabled={isAnswerChecked}
              placeholder="Nhập câu trả lời của bạn..."
              className="w-full p-2 sm:p-3 rounded-xl border-2 border-orange-200 focus:border-rose-500 outline-none text-[clamp(0.9rem,2vh,1.1rem)] font-medium bg-white"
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
              className="w-full py-3 sm:py-4 bg-gradient-to-r from-orange-500 to-rose-500 hover:from-orange-600 hover:to-rose-600 disabled:from-gray-300 disabled:to-gray-400 text-white rounded-2xl font-bold text-lg transition-all shadow-lg active:scale-95"
            >
              Gửi câu trả lời
            </button>
            {isAnswerChecked && (
              <div className={`mt-4 p-4 rounded-xl border-2 flex items-center justify-center gap-2 ${
                shouldHideAnswers
                  ? 'bg-orange-50 border-orange-200 text-orange-700'
                  : shortAnswerText.trim().toLowerCase() === (currentQ.correctAnswer || '').trim().toLowerCase()
                  ? 'bg-green-50 border-green-200 text-green-700'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}>
                {shouldHideAnswers ? (
                  <>
                    <CheckCircle2 className="w-6 h-6 text-orange-500" />
                    <h4 className="font-bold">Đã ghi nhận đáp án!</h4>
                  </>
                ) : shortAnswerText.trim().toLowerCase() === (currentQ.correctAnswer || '').trim().toLowerCase() ? (
                  <>
                    <CheckCircle2 className="w-6 h-6" />
                    <h4 className="font-bold">Đã ghi nhận đáp án! (+10 điểm)</h4>
                  </>
                ) : (
                  <>
                    <XCircle className="w-6 h-6" />
                    <h4 className="font-bold">Đã ghi nhận đáp án!</h4>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {currentQ.type === 'fill_blank' && (
          <div className="flex-1 min-h-0 flex flex-col gap-1.5 pb-1 overflow-y-auto">
            {currentQ.fillBlankItems && currentQ.fillBlankItems.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {currentQ.fillBlankItems.map((item, idx) => {
                  const currentAns = JSON.parse(complexAnswer || '[]').find((a: any) => a.id === item.id);
                  const isChecked = isAnswerChecked;
                  const isItemCorrect = isChecked ? item.acceptedAnswers?.some(a => a.trim().toLowerCase() === (currentAns?.text || '').trim().toLowerCase()) : null;
                  
                  return (
                    <div key={item.id} className={`p-1.5 sm:p-2 bg-white rounded-xl border-2 shadow-sm ${shouldHideAnswers && isChecked ? 'border-orange-400 bg-orange-50' : !shouldHideAnswers && isChecked && isItemCorrect ? 'border-green-400 bg-green-50' : !shouldHideAnswers && isChecked && !isItemCorrect ? 'border-rose-400 bg-rose-50' : 'border-gray-200'}`}>
                      <div className="font-bold text-sm sm:text-base text-gray-800 mb-1">{item.blankId}</div>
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
                        className="w-full p-1.5 text-[clamp(0.85rem,2vh,1rem)] rounded-lg border-2 border-gray-200 focus:border-amber-500 outline-none transition-all"
                      />
                      
                    </div>
                  );
                })}
              </div>
            ) : currentQ.matchingPairs && currentQ.matchingPairs.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {currentQ.matchingPairs.map((pair, idx) => {
                  const currentAns = JSON.parse(complexAnswer || '[]').find((a: any) => a.left === pair.left);
                  const isChecked = isAnswerChecked;
                  const isItemCorrect = isChecked ? (currentAns?.right || '').trim().toLowerCase() === pair.right.trim().toLowerCase() : null;
                  
                  return (
                    <div key={pair.id} className={`p-2 sm:p-3 bg-white rounded-xl border-2 shadow-sm ${shouldHideAnswers && isChecked ? 'border-orange-400 bg-orange-50' : !shouldHideAnswers && isChecked && isItemCorrect ? 'border-green-400 bg-green-50' : !shouldHideAnswers && isChecked && !isItemCorrect ? 'border-rose-400 bg-rose-50' : 'border-gray-200'}`}>
                      <div className="font-bold text-sm sm:text-base text-gray-800 mb-1">{pair.left}</div>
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
                        className="w-full p-1.5 text-[clamp(0.85rem,2vh,1rem)] rounded-lg border-2 border-gray-200 focus:border-amber-500 outline-none transition-all"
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
                  className="w-full p-2 sm:p-3 rounded-xl border-2 border-orange-200 focus:border-rose-500 outline-none text-[clamp(0.9rem,2vh,1.1rem)] font-medium bg-white"
                  onKeyDown={e => e.key === 'Enter' && handleAnswer(shortAnswerText)}
                />
                {isAnswerChecked && (
                  <div className={`mt-4 p-4 rounded-xl border-2 flex items-center justify-center gap-2 ${
                    shouldHideAnswers
                      ? 'bg-orange-50 border-orange-200 text-orange-700'
                      : shortAnswerText.trim().toLowerCase() === (currentQ.correctAnswer || '').trim().toLowerCase()
                      ? 'bg-green-50 border-green-200 text-green-700'
                      : 'bg-red-50 border-red-200 text-red-700'
                  }`}>
                    {shouldHideAnswers ? (
                      <>
                        <CheckCircle2 className="w-6 h-6 text-orange-500" />
                        <h4 className="font-bold">Đã ghi nhận đáp án!</h4>
                      </>
                    ) : shortAnswerText.trim().toLowerCase() === (currentQ.correctAnswer || '').trim().toLowerCase() ? (
                      <>
                        <CheckCircle2 className="w-6 h-6" />
                        <h4 className="font-bold">Đã ghi nhận đáp án! (+10 điểm)</h4>
                      </>
                    ) : (
                      <>
                        <XCircle className="w-6 h-6" />
                        <h4 className="font-bold">Đã ghi nhận đáp án!</h4>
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
                className="shrink-0 w-full py-2 mt-1 bg-gradient-to-r from-orange-500 to-rose-500 hover:from-orange-600 hover:to-rose-600 disabled:from-gray-300 disabled:to-gray-400 text-white rounded-xl font-bold text-[clamp(0.9rem,2vh,1.1rem)] transition-all shadow-md active:scale-95"
              >
                Gửi câu trả lời
              </button>
            )}
          </div>
        )}

        {currentQ.type === 'matching' && (() => {
          const matchColors = [
            'bg-blue-100 border-blue-400 text-blue-800',
            'bg-pink-100 border-pink-400 text-pink-800',
            'bg-green-100 border-green-400 text-green-800',
            'bg-orange-100 border-orange-400 text-orange-800',
            'bg-purple-100 border-purple-400 text-purple-800',
            'bg-teal-100 border-teal-400 text-teal-800',
          ];
          return (
          <div className="flex-1 min-h-0 flex flex-col gap-1.5 pb-1 overflow-y-auto">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                {currentQ.matchingPairs?.map((pair, leftIdx) => {
                  const isMatched = matchingPairs.find(p => p.left === pair.left);
                  const colorClass = isMatched ? matchColors[leftIdx % matchColors.length] : '';
                  return (
                    <button
                      key={`left-${pair.id}`}
                      disabled={isAnswerChecked}
                      onClick={() => {
                        if (isMatched) {
                          setMatchingPairs(matchingPairs.filter(p => p.left !== pair.left));
                        } else {
                          setSelectedLeft(selectedLeft === pair.left ? null : pair.left);
                        }
                      }}
                      className={`w-full p-1.5 rounded-lg text-[clamp(0.8rem,1.8vh,0.95rem)] border-2 text-left font-medium transition-all ${
                        isMatched ? colorClass :
                        selectedLeft === pair.left ? 'bg-rose-50 border-rose-500 text-rose-700 shadow-md transform scale-105' :
                        'bg-white border-orange-100 hover:border-orange-300'
                      }`}
                    >
                      <span className="font-bold mr-2 opacity-70">{leftIdx + 1}.</span> {pair.left}
                    </button>
                  );
                })}
              </div>
              <div className="space-y-2">
                {shuffledRight.map((rightObj, idx) => {
                  const isMatched = matchingPairs.find(p => p.right === rightObj.text);
                  let matchedLeftIdx = -1;
                  if (isMatched) {
                    matchedLeftIdx = currentQ.matchingPairs?.findIndex(p => p.left === isMatched.left) ?? -1;
                  }
                  const colorClass = matchedLeftIdx !== -1 ? matchColors[matchedLeftIdx % matchColors.length] : '';
                  
                  return (
                    <button
                      key={`right-${idx}`}
                      disabled={isAnswerChecked}
                      onClick={() => {
                        if (isMatched) {
                          setMatchingPairs(matchingPairs.filter(p => p.right !== rightObj.text));
                        } else if (selectedLeft) {
                          const leftIndex = currentQ.matchingPairs?.findIndex(p => p.left === selectedLeft);
                          const rightIndex = idx;
                          
                          const newShuffledRight = [...shuffledRight];
                          if (leftIndex !== undefined && leftIndex !== -1) {
                            // Swap items to align them horizontally!
                            const temp = newShuffledRight[leftIndex];
                            newShuffledRight[leftIndex] = newShuffledRight[rightIndex];
                            newShuffledRight[rightIndex] = temp;
                            setShuffledRight(newShuffledRight);
                          }

                          const newPairs = [...matchingPairs, { left: selectedLeft, right: rightObj.text }];
                          setMatchingPairs(newPairs);
                          setSelectedLeft(null);
                        }
                      }}
                      className={`w-full p-1.5 rounded-lg border-2 text-left font-medium text-[clamp(0.8rem,1.8vh,0.95rem)] transition-all ${
                        isMatched ? colorClass :
                        'bg-white border-orange-100 hover:border-orange-300'
                      }`}
                    >
                      <span className="font-bold mr-2 opacity-70">{rightObj.letter}.</span> {rightObj.text}
                    </button>
                  );
                })}
              </div>
            </div>
            {!isAnswerChecked && (
              <button
                onClick={() => {
                  if (matchingPairs.length < currentQ.matchingPairs.length) {
                    toast.error('Vui lòng nối tất cả các ý.');
                    return;
                  }
                  handleAnswer(JSON.stringify(matchingPairs));
                }}
                disabled={isAnswerChecked}
                className="w-full py-3 sm:py-4 mt-4 bg-gradient-to-r from-orange-500 to-rose-500 hover:from-orange-600 hover:to-rose-600 disabled:from-gray-300 disabled:to-gray-400 text-white rounded-2xl font-bold text-lg transition-all shadow-lg active:scale-95"
              >
                Gửi câu trả lời
              </button>
            )}
            {isAnswerChecked && (
              <div className="mt-4 p-4 rounded-xl border-2 flex items-center justify-center gap-2 bg-gray-50 border-gray-200 text-gray-700">
                <CheckCircle2 className="w-6 h-6 text-green-500" />
                <h4 className="font-bold">Đã ghi nhận đáp án!</h4>
              </div>
            )}
          </div>
        )})()}

      </main>
    </div>
  );
}
