const fs = require('fs');
let content = fs.readFileSync('src/components/GasGuideModal.tsx', 'utf-8');

const oldCodeStart = "  const gasCode = \\`function doPost(e) {";
const oldCodeRegex = /const gasCode = \`[\s\S]*?\}\`;/;

const newCode = `const gasCode = \`// ==========================================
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
}\`;`;

content = content.replace(oldCodeRegex, newCode);
fs.writeFileSync('src/components/GasGuideModal.tsx', content, 'utf-8');
