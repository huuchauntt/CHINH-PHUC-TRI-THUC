import React, { useRef } from 'react';
import { MathJax } from 'better-react-mathjax';
import { Type, Code, Superscript, Subscript, Divide, Radical, FlaskConical, SquareSigma, Parentheses, Eye } from 'lucide-react';

interface Props {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  className?: string;
}

export function MathRichInput({ value, onChange, placeholder, rows = 3, className = '' }: Props) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const insertSnippet = (prefix: string, suffix: string = '') => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selectedText = value.substring(start, end);
    
    const replacement = prefix + selectedText + suffix;
    const newValue = value.substring(0, start) + replacement + value.substring(end);
    
    onChange(newValue);
    
    // Restore cursor position slightly after the react render cycle
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + prefix.length, start + prefix.length + selectedText.length);
    }, 0);
  };

  const tools = [
    { label: 'Toán khối (Block)', icon: '$$..$$', onClick: () => insertSnippet('$$\n', '\n$$') },
    { label: 'Toán dòng (Inline)', icon: '\\(..\\)', onClick: () => insertSnippet('\\(', '\\)') },
    { label: 'Phân số', icon: <div className="flex flex-col items-center leading-none" style={{fontSize: '0.65rem'}}><span>a</span><span className="border-t border-gray-700 w-full text-center">b</span></div>, onClick: () => insertSnippet('\\frac{', '}{}') },
    { label: 'Số mũ', icon: <span style={{fontSize: '0.8rem'}}>x²</span>, onClick: () => insertSnippet('^{', '}') },
    { label: 'Chỉ số dưới', icon: <span style={{fontSize: '0.8rem'}}>x₂</span>, onClick: () => insertSnippet('_{', '}') },
    { label: 'Căn bậc 2', icon: <span style={{fontSize: '0.8rem'}}>√x</span>, onClick: () => insertSnippet('\\sqrt{', '}') },
    { label: 'Hóa học', icon: <span className="flex items-center gap-1" style={{fontSize: '0.75rem'}}><FlaskConical size={12}/> H₂O</span>, onClick: () => insertSnippet('\\ce{', '}') },
    { label: 'Độ (°)', icon: <span style={{fontSize: '0.8rem'}}>°</span>, onClick: () => insertSnippet('^\\circ ', '') },
    { label: 'Tích phân', icon: <span style={{fontSize: '0.8rem'}}>∫</span>, onClick: () => insertSnippet('\\int_{', '}^{} ') },
  ];

  return (
    <div className={`border border-gray-300 rounded-xl overflow-hidden bg-white focus-within:ring-2 focus-within:ring-blue-500 focus-within:border-transparent transition-all shadow-sm ${className}`}>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-1 p-2 border-b border-gray-200 bg-gray-50/80">
        <span className="text-[0.65rem] font-bold text-gray-400 uppercase tracking-wider mr-1">Chèn nhanh:</span>
        {tools.map((t, i) => (
          <button
            key={i}
            type="button"
            title={t.label}
            onClick={t.onClick}
            className="h-7 px-2 flex items-center justify-center text-xs font-bold text-gray-600 bg-white border border-gray-200 rounded shadow-sm hover:bg-blue-50 hover:text-blue-600 hover:border-blue-200 transition-colors"
          >
            {t.icon}
          </button>
        ))}
      </div>
      
      {/* Editor */}
      <textarea
        ref={textareaRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={rows}
        className="w-full p-4 border-none outline-none resize-y min-h-[100px] text-gray-800 bg-transparent"
      />
      
      {/* Live Preview */}
      {value.trim() && (
         <div className="p-3 bg-slate-50 border-t border-gray-200">
            <span className="text-[0.65rem] font-bold text-gray-400 uppercase tracking-wider block mb-2 flex items-center gap-1"><Eye size={10}/> Xem trước hiển thị:</span>
            <div className="text-gray-800 text-sm overflow-x-auto pb-1">
              <MathJax>{value}</MathJax>
            </div>
         </div>
      )}
    </div>
  );
}
