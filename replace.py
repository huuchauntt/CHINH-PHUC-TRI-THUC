import re

with open('src/pages/Player.tsx', 'r', encoding='utf-8') as f:
    content = f.read()

replacement = """  if (gameState === 'result') {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center p-4 sm:p-8">
        <div className="w-full max-w-2xl bg-white rounded-3xl shadow-xl overflow-hidden border-t-8 border-rose-500">
          <div className="p-8 text-center bg-gradient-to-b from-rose-50/50 to-white">
            <div className="w-20 h-20 bg-rose-100 rounded-full flex items-center justify-center mx-auto mb-4 shadow-inner">
              <Trophy size={40} className="text-rose-500 drop-shadow-sm" />
            </div>
            <h1 className="text-3xl font-extrabold text-gray-900 mb-2">Hoàn thành!</h1>
            <p className="text-gray-500 mb-6">Bạn đã xuất sắc vượt qua bài kiểm tra</p>
            
            <div className="inline-block bg-white border-2 border-orange-100 rounded-2xl p-6 shadow-sm">
              <p className="text-sm text-orange-500 font-bold mb-1 uppercase tracking-wider">Tổng Điểm</p>
              <p className="text-6xl font-black text-transparent bg-clip-text bg-gradient-to-r from-orange-500 to-rose-500">
                {score}
              </p>
            </div>
          </div>
          
          <div className="px-6 pb-6">
            <h3 className="text-xl font-bold text-gray-800 mb-4 border-b pb-2">Chi tiết đáp án</h3>
            <div className="space-y-4 max-h-[50vh] overflow-y-auto pr-2">
              {questions.map((q, idx) => {
                const pAns = playerAnswers[idx] || '';
                let isCorrect = false;
                let displayAns = pAns;
                let correctDisplay = q.correctAnswer;

                if (!q.type || q.type === 'multiple_choice' || q.type === 'true_false') {
                  isCorrect = pAns === q.correctAnswer;
                  if (q.type === 'true_false') {
                    displayAns = pAns === 'A' ? 'Đúng' : (pAns === 'B' ? 'Sai' : 'Chưa trả lời');
                    correctDisplay = q.correctAnswer === 'A' ? 'Đúng' : 'Sai';
                  }
                } else if (q.type === 'short_answer' || q.type === 'fill_blank') {
                  isCorrect = pAns.trim().toLowerCase() === (q.correctAnswer || '').trim().toLowerCase();
                  displayAns = pAns || 'Chưa trả lời';
                } else if (q.type === 'matching') {
                  try {
                    const pairs = JSON.parse(pAns) as {left: string, right: string}[];
                    isCorrect = pairs.length === q.matchingPairs?.length && 
                                pairs.every(p => q.matchingPairs?.find(mp => mp.left === p.left && mp.right === p.right));
                    displayAns = pairs.map((p, i) => `${i + 1}.${p.left} - ${String.fromCharCode(65 + i)}.${p.right}`).join(', ') || 'Chưa trả lời';
                  } catch (e) {
                    isCorrect = false;
                    displayAns = 'Chưa trả lời';
                  }
                  
                  if (q.matchingPairs) {
                    correctDisplay = q.matchingPairs.map((p, pIdx) => {
                      const letter = String.fromCharCode(65 + pIdx);
                      return `${pIdx + 1}.${p.left} - ${letter}.${p.right}`;
                    }).join('\\n');
                  }
                }

                return (
                  <div key={q.id || idx} className={`p-4 rounded-xl border-l-4 shadow-sm ${isCorrect ? 'bg-green-50 border-green-500' : 'bg-rose-50 border-rose-500'}`}>
                    <p className="font-bold text-gray-800 mb-2">Câu {idx + 1}: <span className="font-normal text-gray-700">{q.text}</span></p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
                      <div className="bg-white p-3 rounded-lg border border-gray-100">
                        <span className="block text-xs font-semibold text-gray-400 mb-1">BẠN CHỌN:</span>
                        <span className={`font-medium ${isCorrect ? 'text-green-700' : 'text-rose-700'}`}>{displayAns}</span>
                      </div>
                      <div className="bg-white p-3 rounded-lg border border-gray-100">
                        <span className="block text-xs font-semibold text-gray-400 mb-1">ĐÁP ÁN ĐÚNG:</span>
                        <span className="font-medium text-gray-700 whitespace-pre-wrap">{correctDisplay}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            
            <button 
              onClick={() => {
                setGameState('login');
                setScore(0);
                setCurrentQuestionIdx(0);
                setPlayerAnswers({});
              }}
              className="w-full mt-6 py-4 bg-gray-900 hover:bg-gray-800 text-white rounded-xl font-bold text-lg transition-transform active:scale-95"
            >
              Trang chủ
            </button>
          </div>
        </div>
      </div>
    );
  }"""

pattern = re.compile(r"  if \(gameState === 'result'\) \{.*?(?=  const currentQ = questions\[currentQuestionIdx\];)", re.DOTALL)
new_content = pattern.sub(replacement + "\n", content)

with open('src/pages/Player.tsx', 'w', encoding='utf-8') as f:
    f.write(new_content)
