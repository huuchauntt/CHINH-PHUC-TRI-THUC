import React, { useState, useEffect, useRef, useCallback } from 'react';
import { MathJax } from 'better-react-mathjax';
import { CheckCircle2, RotateCcw, X, Link2, Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';

export interface MatchingPairItem {
  id?: string;
  left: string;
  right: string;
}

export interface MatchingQuestionViewProps {
  currentQ: {
    matchingPairs?: MatchingPairItem[];
    [key: string]: any;
  };
  shuffledRight: { letter: string; text: string }[];
  matchingPairs: { left: string; right: string }[];
  onChange: (pairs: { left: string; right: string }[]) => void;
  onSubmit: () => void;
  isAnswerChecked: boolean;
}

export const MATCH_PALETTES = [
  {
    stroke: '#2563eb', // blue-600
    cardMatched: 'bg-blue-50/95 border-blue-500 text-blue-950 shadow-sm ring-1 ring-blue-300',
    badge: 'bg-blue-600 text-white',
    dot: 'bg-blue-600 ring-4 ring-blue-100',
  },
  {
    stroke: '#059669', // emerald-600
    cardMatched: 'bg-emerald-50/95 border-emerald-500 text-emerald-950 shadow-sm ring-1 ring-emerald-300',
    badge: 'bg-emerald-600 text-white',
    dot: 'bg-emerald-600 ring-4 ring-emerald-100',
  },
  {
    stroke: '#d97706', // amber-600
    cardMatched: 'bg-amber-50/95 border-amber-500 text-amber-950 shadow-sm ring-1 ring-amber-300',
    badge: 'bg-amber-600 text-white',
    dot: 'bg-amber-600 ring-4 ring-amber-100',
  },
  {
    stroke: '#7c3aed', // violet-600
    cardMatched: 'bg-purple-50/95 border-purple-500 text-purple-950 shadow-sm ring-1 ring-purple-300',
    badge: 'bg-purple-600 text-white',
    dot: 'bg-purple-600 ring-4 ring-purple-100',
  },
  {
    stroke: '#db2777', // pink-600
    cardMatched: 'bg-pink-50/95 border-pink-500 text-pink-950 shadow-sm ring-1 ring-pink-300',
    badge: 'bg-pink-600 text-white',
    dot: 'bg-pink-600 ring-4 ring-pink-100',
  },
  {
    stroke: '#0891b2', // cyan-600
    cardMatched: 'bg-cyan-50/95 border-cyan-500 text-cyan-950 shadow-sm ring-1 ring-cyan-300',
    badge: 'bg-cyan-600 text-white',
    dot: 'bg-cyan-600 ring-4 ring-cyan-100',
  },
  {
    stroke: '#ea580c', // orange-600
    cardMatched: 'bg-orange-50/95 border-orange-500 text-orange-950 shadow-sm ring-1 ring-orange-300',
    badge: 'bg-orange-600 text-white',
    dot: 'bg-orange-600 ring-4 ring-orange-100',
  },
  {
    stroke: '#4f46e5', // indigo-600
    cardMatched: 'bg-indigo-50/95 border-indigo-500 text-indigo-950 shadow-sm ring-1 ring-indigo-300',
    badge: 'bg-indigo-600 text-white',
    dot: 'bg-indigo-600 ring-4 ring-indigo-100',
  },
];

interface ConnectionLine {
  leftKey: string;
  rightKey: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  pairIdx: number;
}

export const MatchingQuestionView: React.FC<MatchingQuestionViewProps> = ({
  currentQ,
  shuffledRight,
  matchingPairs,
  onChange,
  onSubmit,
  isAnswerChecked,
}) => {
  const [selectedLeft, setSelectedLeft] = useState<string | null>(null);
  const [selectedRight, setSelectedRight] = useState<string | null>(null);
  const [lines, setLines] = useState<ConnectionLine[]>([]);

  const containerRef = useRef<HTMLDivElement>(null);
  const leftDotRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const rightDotRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const totalPairs = currentQ.matchingPairs?.length || 0;
  const isAllMatched = totalPairs > 0 && matchingPairs.length >= totalPairs;

  // Calculate SVG line coordinates between connector dots
  const updateLines = useCallback(() => {
    if (!containerRef.current) return;
    const containerRect = containerRef.current.getBoundingClientRect();
    const calculatedLines: ConnectionLine[] = [];

    matchingPairs.forEach((pair, pairIdx) => {
      const leftDot = leftDotRefs.current.get(pair.left);
      const rightDot = rightDotRefs.current.get(pair.right);

      if (leftDot && rightDot) {
        const lRect = leftDot.getBoundingClientRect();
        const rRect = rightDot.getBoundingClientRect();

        const x1 = lRect.left + lRect.width / 2 - containerRect.left;
        const y1 = lRect.top + lRect.height / 2 - containerRect.top;
        const x2 = rRect.left + rRect.width / 2 - containerRect.left;
        const y2 = rRect.top + rRect.height / 2 - containerRect.top;

        const palette = MATCH_PALETTES[pairIdx % MATCH_PALETTES.length];
        calculatedLines.push({
          leftKey: pair.left,
          rightKey: pair.right,
          x1,
          y1,
          x2,
          y2,
          color: palette.stroke,
          pairIdx,
        });
      }
    });

    setLines(calculatedLines);
  }, [matchingPairs]);

  // Recalculate on pair change, layout change, window resize
  useEffect(() => {
    updateLines();
    const timer1 = setTimeout(updateLines, 50);
    const timer2 = setTimeout(updateLines, 200);

    const handleResize = () => updateLines();
    window.addEventListener('resize', handleResize);

    return () => {
      clearTimeout(timer1);
      clearTimeout(timer2);
      window.removeEventListener('resize', handleResize);
    };
  }, [updateLines, matchingPairs, shuffledRight]);

  // ResizeObserver on the container
  useEffect(() => {
    if (!containerRef.current) return;
    const ro = new ResizeObserver(() => updateLines());
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, [updateLines]);

  // Handle clicking an item in Column A (Left)
  const handleLeftClick = (leftText: string) => {
    if (isAnswerChecked) return;

    const existingMatch = matchingPairs.find((p) => p.left === leftText);

    // If this item was already matched: clicking it cancels the match and lets user pick a new one!
    if (existingMatch) {
      const updated = matchingPairs.filter((p) => p.left !== leftText);
      onChange(updated);
      setSelectedLeft(leftText);
      setSelectedRight(null);
      toast.success('Đã hủy nối. Bạn có thể chọn cách ghép mới!', { duration: 1500 });
      return;
    }

    // If user previously selected an item in Column B (Right): connect them immediately!
    if (selectedRight) {
      const cleaned = matchingPairs.filter(
        (p) => p.left !== leftText && p.right !== selectedRight
      );
      const newPairs = [...cleaned, { left: leftText, right: selectedRight }];
      onChange(newPairs);
      setSelectedRight(null);
      setSelectedLeft(null);
      return;
    }

    // Toggle selection
    if (selectedLeft === leftText) {
      setSelectedLeft(null);
    } else {
      setSelectedLeft(leftText);
      setSelectedRight(null);
    }
  };

  // Handle clicking an item in Column B (Right)
  const handleRightClick = (rightText: string) => {
    if (isAnswerChecked) return;

    // If an item in Column A (Left) is already selected: connect immediately!
    if (selectedLeft) {
      const cleaned = matchingPairs.filter(
        (p) => p.left !== selectedLeft && p.right !== rightText
      );
      const newPairs = [...cleaned, { left: selectedLeft, right: rightText }];
      onChange(newPairs);
      setSelectedLeft(null);
      setSelectedRight(null);
      return;
    }

    const existingMatch = matchingPairs.find((p) => p.right === rightText);

    // If already matched: clicking cancels the match
    if (existingMatch) {
      const updated = matchingPairs.filter((p) => p.right !== rightText);
      onChange(updated);
      setSelectedRight(rightText);
      setSelectedLeft(null);
      toast.success('Đã hủy nối. Bạn có thể chọn cách ghép mới!', { duration: 1500 });
      return;
    }

    // Toggle selection
    if (selectedRight === rightText) {
      setSelectedRight(null);
    } else {
      setSelectedRight(rightText);
      setSelectedLeft(null);
    }
  };

  // Unlink a specific pair
  const handleRemovePair = (leftText: string) => {
    if (isAnswerChecked) return;
    const updated = matchingPairs.filter((p) => p.left !== leftText);
    onChange(updated);
    if (selectedLeft === leftText) setSelectedLeft(null);
  };

  // Reset all matches
  const handleResetAll = () => {
    if (isAnswerChecked) return;
    onChange([]);
    setSelectedLeft(null);
    setSelectedRight(null);
    toast.success('Đã xóa tất cả các đường nối để ghép lại.');
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2 pb-1 overflow-y-auto">
      {/* Top Helper Instruction & Control Bar */}
      <div className="bg-orange-50/90 border border-orange-200/80 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-orange-950 shrink-0">
        <div className="flex items-center gap-1.5 font-medium">
          <Link2 size={15} className="text-orange-600 shrink-0" />
          <span>
            {selectedLeft ? (
              <span className="font-bold text-orange-700 animate-pulse">
                👉 Đang chọn Cột A: Bấm 1 ý ở Cột B để nối (hoặc bấm lại để hủy)
              </span>
            ) : selectedRight ? (
              <span className="font-bold text-orange-700 animate-pulse">
                👉 Đang chọn Cột B: Bấm 1 ý ở Cột A để nối (hoặc bấm lại để hủy)
              </span>
            ) : (
              <span>Chọn 1 ý ở Cột A rồi chọn ý ở Cột B để nối. Nhấn lại vào ý đã nối hoặc biểu tượng ✕ để đổi phương án.</span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="bg-white px-2 py-0.5 rounded-md border border-orange-200 font-bold text-orange-700 shadow-2xs">
            Đã nối: {matchingPairs.length}/{totalPairs}
          </span>
          {matchingPairs.length > 0 && !isAnswerChecked && (
            <button
              type="button"
              onClick={handleResetAll}
              className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-white hover:bg-rose-50 border border-rose-200 text-rose-600 font-semibold transition-colors shadow-2xs"
              title="Xóa tất cả các đường nối"
            >
              <RotateCcw size={12} />
              <span>Nối lại</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Matching Board with SVG Connector Overlay */}
      <div ref={containerRef} className="relative w-full py-1">
        {/* SVG Curve Connectors */}
        <svg className="absolute inset-0 w-full h-full pointer-events-none z-10 overflow-visible">
          {lines.map((line) => {
            const dx = Math.abs(line.x2 - line.x1);
            const cpOffset = Math.max(20, dx * 0.45);
            const pathData = `M ${line.x1} ${line.y1} C ${line.x1 + cpOffset} ${line.y1}, ${line.x2 - cpOffset} ${line.y2}, ${line.x2} ${line.y2}`;

            return (
              <g key={`${line.leftKey}-${line.rightKey}`}>
                {/* Background white contrast outline */}
                <path
                  d={pathData}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth="6"
                  strokeLinecap="round"
                  opacity="0.95"
                />
                {/* Colored connecting line */}
                <path
                  d={pathData}
                  fill="none"
                  stroke={line.color}
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  className="transition-all duration-200"
                />
                {/* Connector dots at both endpoints */}
                <circle cx={line.x1} cy={line.y1} r="5" fill={line.color} stroke="#ffffff" strokeWidth="2" />
                <circle cx={line.x2} cy={line.y2} r="5" fill={line.color} stroke="#ffffff" strokeWidth="2" />
              </g>
            );
          })}
        </svg>

        {/* Two Columns Grid */}
        <div className="grid grid-cols-2 gap-3.5 sm:gap-6 md:gap-8 relative z-20">
          {/* Column A (Left) */}
          <div className="space-y-3 sm:space-y-3.5">
            <div className="text-xs sm:text-sm font-black uppercase tracking-wider text-slate-600 px-1 flex items-center justify-between">
              <span>Cột A (Vế trái)</span>
            </div>

            {currentQ.matchingPairs?.map((pair, leftIdx) => {
              const matchedPairIdx = matchingPairs.findIndex((p) => p.left === pair.left);
              const isMatched = matchedPairIdx !== -1;
              const matchedPair = isMatched ? matchingPairs[matchedPairIdx] : null;
              const matchedRightObj = matchedPair
                ? shuffledRight.find((r) => r.text === matchedPair.right)
                : null;
              const matchedRightLetter = matchedRightObj?.letter || '?';
              const palette = isMatched
                ? MATCH_PALETTES[matchedPairIdx % MATCH_PALETTES.length]
                : MATCH_PALETTES[0];
              const isSelected = selectedLeft === pair.left;

              return (
                <div
                  key={`left-${pair.id || leftIdx}`}
                  onClick={() => handleLeftClick(pair.left)}
                  className={`group relative rounded-2xl p-3 sm:p-4 md:p-4.5 border-2 transition-all cursor-pointer select-none flex items-center justify-between gap-2.5 ${
                    isMatched
                      ? palette.cardMatched
                      : isSelected
                      ? 'bg-amber-50 border-amber-500 shadow-lg ring-4 ring-amber-200 scale-[1.01]'
                      : 'bg-white border-slate-200 hover:border-orange-300 hover:bg-orange-50/20 shadow-sm hover:shadow-md'
                  } ${isAnswerChecked ? 'cursor-default' : ''}`}
                >
                  <div className="flex-1 min-w-0 pr-1">
                    <div className="flex items-center gap-1.5 mb-1.5 flex-wrap">
                      <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-800 text-white text-xs sm:text-sm font-black shrink-0">
                        {leftIdx + 1}
                      </span>

                      {isMatched && (
                        <span className={`inline-flex items-center gap-1 text-xs font-black px-2.5 py-0.5 rounded-lg shadow-xs ${palette.badge}`}>
                          <span>Nối với: {matchedRightLetter}</span>
                          {!isAnswerChecked && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRemovePair(pair.left);
                              }}
                              className="hover:bg-black/20 rounded-full p-0.5 transition-colors cursor-pointer"
                              title="Hủy nối"
                            >
                              <X size={13} />
                            </button>
                          )}
                        </span>
                      )}

                      {isSelected && (
                        <span className="text-xs font-black text-amber-800 bg-amber-100 px-2 py-0.5 rounded-lg animate-pulse">
                          Đang chọn...
                        </span>
                      )}
                    </div>

                    <div className="text-sm sm:text-base md:text-lg font-bold text-slate-800 leading-snug break-words">
                      <MathJax>{pair.left}</MathJax>
                    </div>
                  </div>

                  {/* Connector anchor dot on the right side */}
                  <div
                    ref={(el) => {
                      if (el) leftDotRefs.current.set(pair.left, el);
                      else leftDotRefs.current.delete(pair.left);
                    }}
                    className={`w-4 h-4 rounded-full shrink-0 border-2 transition-all ${
                      isMatched
                        ? `${palette.dot} border-white scale-115`
                        : isSelected
                        ? 'bg-amber-500 border-white ring-4 ring-amber-200 scale-125 animate-pulse'
                        : 'bg-white border-slate-300 group-hover:border-orange-400 group-hover:scale-115'
                    }`}
                  />
                </div>
              );
            })}
          </div>

          {/* Column B (Right) */}
          <div className="space-y-3 sm:space-y-3.5">
            <div className="text-xs sm:text-sm font-black uppercase tracking-wider text-slate-600 px-1 flex items-center justify-between">
              <span>Cột B (Vế phải)</span>
            </div>

            {shuffledRight.map((rightObj, rightIdx) => {
              const matchedPairIdx = matchingPairs.findIndex((p) => p.right === rightObj.text);
              const isMatched = matchedPairIdx !== -1;
              const matchedPair = isMatched ? matchingPairs[matchedPairIdx] : null;
              const matchedLeftIdx = matchedPair
                ? currentQ.matchingPairs?.findIndex((p) => p.left === matchedPair.left) ?? -1
                : -1;
              const matchedLeftNum = matchedLeftIdx !== -1 ? matchedLeftIdx + 1 : '?';
              const palette = isMatched
                ? MATCH_PALETTES[matchedPairIdx % MATCH_PALETTES.length]
                : MATCH_PALETTES[0];
              const isSelected = selectedRight === rightObj.text;

              return (
                <div
                  key={`right-${rightObj.letter}-${rightIdx}`}
                  onClick={() => handleRightClick(rightObj.text)}
                  className={`group relative rounded-2xl p-3 sm:p-4 md:p-4.5 border-2 transition-all cursor-pointer select-none flex items-center justify-between gap-2.5 ${
                    isMatched
                      ? palette.cardMatched
                      : isSelected
                      ? 'bg-amber-50 border-amber-500 shadow-lg ring-4 ring-amber-200 scale-[1.01]'
                      : 'bg-white border-slate-200 hover:border-orange-300 hover:bg-orange-50/20 shadow-sm hover:shadow-md'
                  } ${isAnswerChecked ? 'cursor-default' : ''}`}
                >
                  {/* Connector anchor dot on the left side */}
                  <div
                    ref={(el) => {
                      if (el) rightDotRefs.current.set(rightObj.text, el);
                      else rightDotRefs.current.delete(rightObj.text);
                    }}
                    className={`w-4 h-4 rounded-full shrink-0 border-2 transition-all ${
                      isMatched
                        ? `${palette.dot} border-white scale-115`
                        : isSelected
                        ? 'bg-amber-500 border-white ring-4 ring-amber-200 scale-125 animate-pulse'
                        : 'bg-white border-slate-300 group-hover:border-orange-400 group-hover:scale-115'
                    }`}
                  />

                  <div className="flex-1 min-w-0 pl-1">
                    <div className="flex items-center gap-1.5 mb-1.5 flex-wrap">
                      <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-800 text-white text-xs sm:text-sm font-black shrink-0">
                        {rightObj.letter}
                      </span>

                      {isMatched && (
                        <span className={`inline-flex items-center gap-1 text-xs font-black px-2.5 py-0.5 rounded-lg shadow-xs ${palette.badge}`}>
                          <span>Từ ý: {matchedLeftNum}</span>
                          {!isAnswerChecked && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (matchedPair) handleRemovePair(matchedPair.left);
                              }}
                              className="hover:bg-black/20 rounded-full p-0.5 transition-colors cursor-pointer"
                              title="Hủy nối"
                            >
                              <X size={13} />
                            </button>
                          )}
                        </span>
                      )}

                      {isSelected && (
                        <span className="text-xs font-black text-amber-800 bg-amber-100 px-2 py-0.5 rounded-lg animate-pulse">
                          Đang chọn...
                        </span>
                      )}
                    </div>

                    <div className="text-sm sm:text-base md:text-lg font-bold text-slate-800 leading-snug break-words">
                      <MathJax>{rightObj.text}</MathJax>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Action / Submit Button */}
      {!isAnswerChecked && (
        <button
          type="button"
          onClick={() => {
            if (matchingPairs.length < totalPairs) {
              toast.error(`Vui lòng nối đủ tất cả ${totalPairs} cặp trước khi gửi bài!`);
              return;
            }
            onSubmit();
          }}
          disabled={isAnswerChecked}
          className={`w-full py-3.5 sm:py-4 md:py-5 mt-3 sm:mt-4 rounded-2xl md:rounded-3xl font-black text-base sm:text-lg md:text-xl transition-all shadow-lg active:scale-[0.98] flex items-center justify-center gap-2.5 ${
            isAllMatched
              ? 'bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 hover:from-emerald-600 hover:to-teal-700 text-white ring-4 ring-emerald-300/60 shadow-emerald-500/30 animate-pulse'
              : 'bg-gradient-to-r from-orange-500 via-rose-500 to-pink-500 hover:from-orange-600 hover:to-rose-600 text-white'
          }`}
        >
          <Sparkles size={22} />
          <span>Gửi câu trả lời ({matchingPairs.length}/{totalPairs} cặp)</span>
        </button>
      )}

      {isAnswerChecked && (
        <div className="mt-3 p-4 sm:p-5 rounded-2xl md:rounded-3xl border-2 flex items-center justify-center gap-3 bg-emerald-50 border-emerald-400 text-emerald-900 font-black text-base sm:text-lg shadow-md animate-in fade-in">
          <CheckCircle2 className="w-7 h-7 text-emerald-600" />
          <span>Đã ghi nhận đáp án ghép nối thành công!</span>
        </div>
      )}
    </div>
  );
};
