import { GoogleGenAI, Type, Schema } from '@google/genai';
import { Question } from '../types';

function getAIClient() {
  const localKey = typeof window !== 'undefined' ? localStorage.getItem('GEMINI_API_KEY') : null;
  const envKey = import.meta.env.VITE_GEMINI_API_KEY || (typeof process !== 'undefined' ? process.env.GEMINI_API_KEY : '');
  const apiKey = localKey || envKey;
  
  if (!apiKey) {
    throw new Error("Vui lòng cấu hình Gemini API Key trong phần Cài đặt hệ thống!");
  }
  
  return new GoogleGenAI({ 
    apiKey: apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      }
    }
  });
}

const responseSchema: Schema = {
  type: Type.ARRAY,
  description: "Danh sách các câu hỏi",
  items: {
    type: Type.OBJECT,
    properties: {
      type: {
        type: Type.STRING,
        description: "Loại câu hỏi: multiple_choice (trắc nghiệm), true_false (đúng/sai), short_answer (trả lời ngắn), fill_blank (điền khuyết), matching (ghép nối)",
      },
      timeLimit: {
        type: Type.INTEGER,
        description: "Thời gian cho câu hỏi (giây), mặc định 15",
      },
      question: {
        type: Type.STRING,
        description: "Nội dung câu hỏi",
      },
      optionA: {
        type: Type.STRING,
        description: "Đáp án A (cho multiple_choice) hoặc 'Đúng' (cho true_false)",
      },
      optionB: {
        type: Type.STRING,
        description: "Đáp án B (cho multiple_choice) hoặc 'Sai' (cho true_false)",
      },
      optionC: {
        type: Type.STRING,
        description: "Đáp án C (chỉ cho multiple_choice)",
      },
      optionD: {
        type: Type.STRING,
        description: "Đáp án D (chỉ cho multiple_choice)",
      },
      correctAnswer: {
        type: Type.STRING,
        description: "Đáp án đúng (A/B/C/D cho trắc nghiệm, A/B cho đúng/sai, hoặc nội dung text cho trả lời ngắn/điền khuyết)",
      },
      matchingPairs: {
        type: Type.ARRAY,
        description: "Các cặp ghép nối (chỉ dùng cho loại matching)",
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            left: { type: Type.STRING },
            right: { type: Type.STRING }
          },
          required: ["id", "left", "right"]
        }
      },
      trueFalseItems: {
        type: Type.ARRAY,
        description: "Các phát biểu (chỉ dùng cho loại true_false)",
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            text: { type: Type.STRING },
            isTrue: { type: Type.BOOLEAN }
          },
          required: ["id", "text", "isTrue"]
        }
      },
      fillBlankItems: {
        type: Type.ARRAY,
        description: "Các chỗ trống (chỉ dùng cho loại fill_blank)",
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            blankId: { type: Type.STRING, description: "VD: Chỗ trống 1" },
            acceptedAnswers: { 
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: "Các đáp án được chấp nhận"
            }
          },
          required: ["id", "blankId", "acceptedAnswers"]
        }
      },
      topic: {
        type: Type.STRING,
        description: "Chủ đề của câu hỏi",
      },
      imageUrl: {
        type: Type.STRING,
        description: "URL hình ảnh minh họa cho câu hỏi (nếu cần thiết, nếu không thì để trống)",
      },
      audioUrl: {
        type: Type.STRING,
        description: "URL âm thanh cho câu hỏi (nếu cần thiết, nếu không thì để trống)",
      },
      videoUrl: {
        type: Type.STRING,
        description: "URL video cho câu hỏi (nếu cần thiết, nếu không thì để trống)",
      }
    },
    required: ["type", "question", "topic"],
  },
};

export async function generateQuestions(topic: string, count: number = 5): Promise<Question[]> {
  const prompt = `Tạo ${count} câu hỏi đa dạng về chủ đề: "${topic}". 
  Mức độ phù hợp cho học sinh tham gia trò chơi Chinh Phục Tri Thức.
  Hãy tạo ngẫu nhiên các loại câu hỏi sau:
  - multiple_choice: Trắc nghiệm 4 đáp án (cần optionA, optionB, optionC, optionD, correctAnswer là A/B/C/D).
  - true_false: Đúng/Sai gồm NHIỀU PHÁT BIỂU. Bắt buộc dùng mảng 'trueFalseItems': 'text' là câu phát biểu, 'isTrue' là boolean.
  - short_answer: Trả lời ngắn (cần correctAnswer là câu trả lời ngắn gọn).
  - fill_blank: Điền khuyết. Bắt buộc dùng mảng 'fillBlankItems': 'blankId' là "Chỗ trống 1", 'acceptedAnswers' là mảng các từ hợp lệ (dùng [1], [2] trong question để đánh dấu chỗ trống).
  - matching: Ghép nối (cần mảng 'matchingPairs' gồm các cặp 'left' và 'right').
  Thời gian (timeLimit) mặc định là 15 giây, có thể tăng lên 30-60 giây cho câu khó.
  Nếu chủ đề yêu cầu hoặc phù hợp, bạn có thể thêm URL hình ảnh (imageUrl), âm thanh (audioUrl), hoặc video (videoUrl) có thật trên internet để minh họa cho câu hỏi.`;

  try {
    const ai = getAIClient();
    const response = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: responseSchema,
        temperature: 0.7,
      }
    });

    const text = response.text;
    if (text) {
      const questions = JSON.parse(text) as Question[];
      return questions;
    }
    return [];
  } catch (error) {
    console.error("Error generating questions:", error);
    throw new Error("Không thể tạo câu hỏi bằng AI lúc này.");
  }
}

export async function generateQuestionsFromImage(imageBase64: string): Promise<Question[]> {
  const prompt = `Hãy trích xuất các câu hỏi từ ảnh này thành định dạng JSON. 
  Phân loại loại câu hỏi (multiple_choice, true_false, short_answer, fill_blank, matching) và điền các trường tương ứng. 
  Nếu là trắc nghiệm, đảm bảo có đủ đáp án và chỉ ra đáp án đúng nếu có thể suy luận (hoặc có đánh dấu trong ảnh), nếu không mặc định là A. 
  Phân loại chủ đề phù hợp.`;

  try {
    // Remove data:image/jpeg;base64, prefix if present
    const base64Data = imageBase64.split(',')[1] || imageBase64;
    
    const ai = getAIClient();
    const response = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents: {
        parts: [
          { text: prompt },
          { inlineData: { data: base64Data, mimeType: "image/jpeg" } }
        ]
      },
      config: {
        responseMimeType: "application/json",
        responseSchema: responseSchema,
        temperature: 0.2,
      }
    });
    
    const text = response.text;
    if (text) {
      const questions = JSON.parse(text) as Question[];
      return questions;
    }
    return [];
  } catch (error) {
    console.error("Error generating questions from image:", error);
    throw new Error("Không thể trích xuất câu hỏi từ ảnh lúc này.");
  }
}
