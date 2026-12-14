import test from 'node:test';
import assert from 'node:assert/strict';
import {
  inferFileMimeType,
  isMultimodalDocumentMime,
  isSupportedUploadFile,
} from './fileUploadHelper';

test('inferFileMimeType recognizes Word, RTF, ODT, PDF, JPEG, PNG, HTML, and text formats', () => {
  assert.equal(
    inferFileMimeType('resume.docx', ''),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  assert.equal(inferFileMimeType('resume.doc', ''), 'application/msword');
  assert.equal(inferFileMimeType('resume.rtf', ''), 'application/rtf');
  assert.equal(inferFileMimeType('resume.odt', ''), 'application/vnd.oasis.opendocument.text');
  assert.equal(inferFileMimeType('resume.pdf', ''), 'application/pdf');
  assert.equal(inferFileMimeType('RESUME.PDF', 'application/octet-stream'), 'application/pdf');
  assert.equal(inferFileMimeType('candidate_photo.jpeg', ''), 'image/jpeg');
  assert.equal(inferFileMimeType('scan.JPG', 'image/jpg'), 'image/jpeg');
  assert.equal(inferFileMimeType('cv.png', 'image/png'), 'image/png');
  assert.equal(inferFileMimeType('cv.webp', ''), 'image/webp');
  assert.equal(inferFileMimeType('cv.html', ''), 'text/html');
  assert.equal(inferFileMimeType('notes.txt', ''), 'text/plain');
});

test('isSupportedUploadFile allows Word, RTF, ODT, PDF, images, and text files while rejecting executables', () => {
  assert.equal(isSupportedUploadFile('cv.docx', ''), true);
  assert.equal(isSupportedUploadFile('cv.doc', 'application/msword'), true);
  assert.equal(isSupportedUploadFile('cv.rtf', ''), true);
  assert.equal(isSupportedUploadFile('cv.odt', ''), true);
  assert.equal(isSupportedUploadFile('cv.pdf', 'application/pdf'), true);
  assert.equal(isSupportedUploadFile('cv.jpeg', 'image/jpeg'), true);
  assert.equal(isSupportedUploadFile('cv.jpg', ''), true);
  assert.equal(isSupportedUploadFile('cv.png', ''), true);
  assert.equal(isSupportedUploadFile('cv.html', ''), true);
  assert.equal(isSupportedUploadFile('cv.csv', ''), true);
  assert.equal(isSupportedUploadFile('cv.txt', 'text/plain'), true);
  assert.equal(isSupportedUploadFile('archive.zip', 'application/zip'), false);
  assert.equal(isSupportedUploadFile('app.exe', ''), false);
});

test('isMultimodalDocumentMime flags pdf and image formats for Gemini parsing', () => {
  assert.equal(isMultimodalDocumentMime('application/pdf'), true);
  assert.equal(isMultimodalDocumentMime('image/jpeg'), true);
  assert.equal(isMultimodalDocumentMime('image/png'), true);
  assert.equal(isMultimodalDocumentMime('image/webp'), true);
  assert.equal(
    isMultimodalDocumentMime('application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    false
  );
  assert.equal(isMultimodalDocumentMime('text/plain'), false);
});
