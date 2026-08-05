import { QRCodeSVG } from 'qrcode.react';
import { ArrowLeft, Printer } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export default function Printables() {
  const navigate = useNavigate();
  const studentCount = 60; // Generate 60 cards

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="print:hidden bg-white p-4 shadow-sm flex justify-between items-center sticky top-0 z-10">
        <div className="flex items-center gap-4">
          <button onClick={() => navigate('/admin')} className="p-2 hover:bg-gray-100 rounded-full">
            <ArrowLeft size={24} />
          </button>
          <h1 className="text-xl font-bold text-gray-900">Thẻ QR cho học sinh (Paper Mode)</h1>
        </div>
        <button 
          onClick={handlePrint}
          className="flex items-center gap-2 px-6 py-2 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl shadow-md transition-colors"
        >
          <Printer size={20} />
          In thẻ
        </button>
      </div>

      <div className="p-8 print:p-0">
        <div className="max-w-5xl mx-auto bg-white print:bg-transparent print:shadow-none shadow-lg rounded-2xl p-8 print:p-0">
          <div className="print:hidden mb-8 text-gray-600">
            <p>Hướng dẫn:</p>
            <ul className="list-disc ml-5 mt-2 space-y-1">
              <li>In trang này ra giấy (khuyên dùng giấy A4, in 1 mặt).</li>
              <li>Mỗi học sinh sẽ nhận 1 thẻ có đánh số tương ứng.</li>
              <li>Khi trả lời, học sinh xoay thẻ sao cho chữ cái đáp án (A, B, C, D) hướng lên trên.</li>
              <li>Giáo viên dùng điện thoại quét thẻ để nhận đáp án.</li>
            </ul>
          </div>

          <div className="grid grid-cols-2 gap-12 print:gap-16">
            {Array.from({ length: studentCount }).map((_, i) => {
              const id = i + 1;
              return (
                <div key={id} className="flex flex-col items-center justify-center aspect-square relative break-inside-avoid">
                  {/* Labels on the OUTSIDE */}
                  <div className="absolute top-0 left-1/2 -translate-x-1/2 text-6xl font-black">A</div>
                  <div className="absolute right-0 top-1/2 -translate-y-1/2 text-6xl font-black rotate-90">B</div>
                  <div className="absolute bottom-0 left-1/2 -translate-x-1/2 text-6xl font-black rotate-180">C</div>
                  <div className="absolute left-0 top-1/2 -translate-y-1/2 text-6xl font-black -rotate-90">D</div>

                  {/* Inner Card (Bordered) */}
                  <div className="border-[8px] border-black relative flex items-center justify-center w-[75%] h-[75%] p-4">
                    {/* Corners - clearly identifying student ID */}
                    <div className="absolute top-2 left-2 text-3xl font-black">{id}</div>
                    <div className="absolute bottom-2 right-2 text-3xl font-black rotate-180">{id}</div>
                    
                    {/* Simplified QR Code */}
                    <div className="w-[80%] h-[80%] flex items-center justify-center">
                      <QRCodeSVG 
                        value={`S${id}`} 
                        className="w-full h-full"
                        level="L"
                        includeMargin={false}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
