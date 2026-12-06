import path from 'path';
import mammoth from 'mammoth';
import { extractText } from 'unpdf';

export interface ParsedDocumentResult {
  fileType: 'pdf' | 'docx' | 'txt';
  extractedText: string;
  wordCount: number;
  chunkCount: number;
  truncated: boolean;
}

const MAX_TEXT_CHARS = 115_000;

export function detectAllowedFileType(fileName: string, mimeType: string): 'pdf' | 'docx' | 'txt' | null {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.pdf' || mimeType === 'application/pdf') return 'pdf';
  if (
    ext === '.docx' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (ext === '.txt' || ext === '.md' || mimeType === 'text/plain' || mimeType === 'text/markdown') {
    return 'txt';
  }
  return null;
}

export async function parseUploadedDocument(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
): Promise<ParsedDocumentResult> {
  const fileType = detectAllowedFileType(fileName, mimeType);
  if (!fileType) {
    throw new Error('Unsupported file type. Please upload a PDF, DOCX, or TXT document.');
  }

  let rawText = '';
  if (fileType === 'txt') {
    rawText = buffer.toString('utf-8');
  } else if (fileType === 'docx') {
    const result = await mammoth.extractRawText({ buffer });
    rawText = result.value ?? '';
  } else if (fileType === 'pdf') {
    const result = await extractText(new Uint8Array(buffer), { mergePages: true });
    rawText = Array.isArray(result.text) ? result.text.join('\n\n') : String(result.text ?? '');
  }

  const cleaned = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!cleaned) {
    throw new Error(
      'No readable text could be extracted from this file. If this is a scanned PDF without embedded text, please upload a text-based PDF, DOCX, or TXT file.',
    );
  }

  const truncated = cleaned.length > MAX_TEXT_CHARS;
  const extractedText = truncated ? cleaned.slice(0, MAX_TEXT_CHARS) : cleaned;
  const words = extractedText.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const chunkCount = Math.max(1, Math.ceil(wordCount / 350));

  return {
    fileType,
    extractedText,
    wordCount,
    chunkCount,
    truncated,
  };
}
