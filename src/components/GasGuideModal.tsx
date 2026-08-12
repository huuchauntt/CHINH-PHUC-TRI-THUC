import React from 'react';
import { X, Copy, ExternalLink, Check } from 'lucide-react';
import { useState } from 'react';

interface GasGuideModalProps {
  onClose: () => void;
}

export default function GasGuideModal({ onClose }: GasGuideModalProps) {
  const [copied, setCopied] = useState(false);

  const gasCode = `// ==========================================
// MÃ GOOGLE APPS SCRIPT CHO HỆ THỐNG APP QUIZ
// ==========================================

const SPREADSHEET_NAME = "AppQuiz_Database";
const MEDIA_FOLDER_NAME = "AppQuizMedia";

// 1. Tự động tạo hoặc lấy File Excel (Spreadsheet)
function getDatabase() {
  let files = DriveApp.getFilesByName(SPREADSHEET_NAME);
  let ss;
  if (files.hasNext()) {
    ss = SpreadsheetApp.open(files.next());
  } else {
    // Nếu chưa có, tạo file mới và thêm các Sheet cơ bản
    ss = SpreadsheetApp.create(SPREADSHEET_NAME);
    ss.insertSheet("KhoCauHoi");
    ss.insertSheet("KetQua");
    ss.insertSheet("LopHoc");
    ss.deleteSheet(ss.getSheets()[0]); // Xóa sheet mặc định
    
    // Ghi tiêu đề cột (Headers)
    ss.getSheetByName("KhoCauHoi").appendRow(["ID", "Loại", "Câu hỏi", "Đáp án A", "Đáp án B", "Đáp án C", "Đáp án D", "Đáp án đúng", "Giải thích", "Media"]);
    ss.getSheetByName("KetQua").appendRow(["Thời gian", "Tên học sinh", "Thiết bị", "Điểm số"]);
    ss.getSheetByName("LopHoc").appendRow(["Mã Lớp", "Tên Lớp", "Sĩ số", "Ghi chú"]);
  }
  return ss;
}

// 2. Xử lý yêu cầu lấy dữ liệu (Tải từ kho câu hỏi)
function doGet(e) {
  var action = e.parameter.action;
  
  if (action === 'getBankQuestions') {
    var ss = getDatabase();
    var sheet = ss.getSheetByName("KhoCauHoi");
    if (!sheet) return responseJSON([]);
    
    var data = sheet.getDataRange().getValues();
    if (data.length <= 1) return responseJSON([]); // Chỉ có header
    
    var questions = [];
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      questions.push({
        id: row[0],
        type: row[1] || 'multiple_choice',
        question: row[2],
        optionA: row[3],
        optionB: row[4],
        optionC: row[5],
        optionD: row[6],
        correctAnswer: row[7],
        explanation: row[8],
        imageUrl: row[9] // Chứa link media chung
      });
    }
    return responseJSON(questions);
  }
  return responseJSON({ status: "success", message: "API is running" });
}

// 3. Xử lý yêu cầu gửi dữ liệu lên (Upload & Lưu trữ)
function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    
    // A. XỬ LÝ UPLOAD FILE MEDIA LÊN DRIVE
    if (data.base64 && data.filename) {
      var fileData = Utilities.base64Decode(data.base64);
      var blob = Utilities.newBlob(fileData, data.mimetype, data.filename);
      
      var folders = DriveApp.getFoldersByName(MEDIA_FOLDER_NAME);
      var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(MEDIA_FOLDER_NAME);
      folder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      
      var file = folder.createFile(blob);
      return responseJSON({ status: "success", url: file.getUrl(), id: file.getId() });
    }
    
    // B. XỬ LÝ LƯU VÀO TRANG TÍNH (SPREADSHEET)
    var action = data.action;
    var payload = data.payload;
    var ss = getDatabase();
    
    if (action === 'saveToBank') {
      var sheet = ss.getSheetByName("KhoCauHoi") || ss.insertSheet("KhoCauHoi");
      for (var i = 0; i < payload.length; i++) {
        var q = payload[i];
        sheet.appendRow([
          q.id || new Date().getTime(),
          q.type || 'multiple_choice',
          q.question || '',
          q.optionA || '',
          q.optionB || '',
          q.optionC || '',
          q.optionD || '',
          q.correctAnswer || '',
          q.explanation || '',
          q.imageUrl || q.audioUrl || q.videoUrl || ''
        ]);
      }
      return responseJSON({ status: "success" });
    }
    
    if (action === 'saveScore') {
      var sheet = ss.getSheetByName("KetQua") || ss.insertSheet("KetQua");
      sheet.appendRow([
        new Date().toLocaleString('vi-VN'),
        payload.playerName || 'Ẩn danh',
        payload.deviceId || 'web',
        payload.score || 0
      ]);
      return responseJSON({ status: "success" });
    }
    
    return responseJSON({ status: "error", message: "Unknown action" });
    
  } catch (error) {
    return responseJSON({ status: "error", message: error.toString() });
  }
}

// 4. Bắt buộc để tránh lỗi CORS trên Web
function doOptions(e) {
  return responseJSON({});
}

// 5. Hàm trả về định dạng chuẩn
function responseJSON(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}`;

  const copyToClipboard = () => {
    navigator.clipboard.writeText(gasCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[60] p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50">
          <h3 className="text-xl font-bold text-gray-900">Hướng dẫn tạo Google Apps Script</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 transition-colors p-2 rounded-full hover:bg-gray-200">
            <X size={24} />
          </button>
        </div>
        
        <div className="p-6 overflow-y-auto flex-1 text-gray-700 space-y-6">
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-amber-800 text-sm">
            <p><strong>Lưu ý:</strong> Dữ liệu ảnh/video sẽ được tải thẳng lên Google Drive của bạn (không tốn dung lượng của hệ thống). Google Drive miễn phí có 15GB nên bạn có thể thoải mái lưu trữ đề thi của mình.</p>
          </div>

          <div className="space-y-4">
            <h4 className="font-bold text-lg text-gray-900 flex items-center gap-2">
              <span className="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-sm">1</span>
              Tạo dự án Apps Script
            </h4>
            <p className="pl-10">
              Truy cập <a href="https://script.google.com/" target="_blank" rel="noreferrer" className="text-blue-600 hover:underline inline-flex items-center gap-1">script.google.com <ExternalLink size={14}/></a> và tạo một "Dự án mới" (New Project).
            </p>
          </div>

          <div className="space-y-4">
            <h4 className="font-bold text-lg text-gray-900 flex items-center gap-2">
              <span className="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-sm">2</span>
              Dán mã kịch bản
            </h4>
            <p className="pl-10">Xóa toàn bộ mã cũ và dán đoạn mã dưới đây vào file <code>Mã.gs</code> (hoặc <code>Code.gs</code>):</p>
            <div className="pl-10 relative group">
              <button 
                onClick={copyToClipboard}
                className="absolute top-2 right-2 p-2 bg-gray-800/80 hover:bg-gray-800 text-white rounded-lg transition-colors flex items-center gap-2 text-sm"
              >
                {copied ? <><Check size={16}/> Đã chép</> : <><Copy size={16}/> Chép mã</>}
              </button>
              <pre className="bg-gray-900 text-gray-100 p-4 rounded-xl overflow-x-auto text-sm font-mono leading-relaxed border border-gray-800">
                {gasCode}
              </pre>
            </div>
          </div>

          <div className="space-y-4">
            <h4 className="font-bold text-lg text-gray-900 flex items-center gap-2">
              <span className="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-sm">3</span>
              Triển khai (Deploy)
            </h4>
            <ul className="pl-10 list-disc ml-5 space-y-2">
              <li>Nhấn nút <strong>Triển khai (Deploy)</strong> ở góc trên bên phải &gt; Chọn <strong>Tùy chọn triển khai mới (New deployment)</strong>.</li>
              <li>Nhấn vào biểu tượng bánh răng ở mục "Loại" (Select type) và chọn <strong>Ứng dụng web (Web app)</strong>.</li>
              <li>Mô tả: Nhập gì cũng được (vd: "Api up anh").</li>
              <li>Ứng dụng web thực thi bằng: Chọn <strong>Tôi (Me)</strong>.</li>
              <li>Những người có quyền truy cập: Chọn <strong>Bất kỳ ai (Anyone)</strong> (Rất quan trọng, nếu không sẽ bị lỗi CORS).</li>
              <li>Nhấn <strong>Triển khai</strong>. Ở lần đầu, Google sẽ yêu cầu "Cấp quyền truy cập", bạn cứ bấm cho phép và tiếp tục (Advanced &gt; Go to project).</li>
            </ul>
          </div>

          <div className="space-y-4">
            <h4 className="font-bold text-lg text-gray-900 flex items-center gap-2">
              <span className="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-sm">4</span>
              Sao chép URL
            </h4>
            <p className="pl-10">
              Copy đường link ở dòng <strong>URL ứng dụng web (Web app URL)</strong>, sau đó quay lại trang này và dán vào ô cài đặt.
            </p>
          </div>
        </div>

        <div className="p-4 border-t border-gray-100 bg-white flex justify-end">
          <button 
            onClick={onClose}
            className="px-6 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium rounded-xl transition-colors"
          >
            Đã hiểu, đóng lại
          </button>
        </div>
      </div>
    </div>
  );
}
