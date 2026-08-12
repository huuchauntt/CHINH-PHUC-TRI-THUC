import aruco from 'js-aruco2';
const detector = new aruco.AR.Detector({ dictionaryName: 'ARUCO' });
const mockImageData = { width: 10, height: 10, data: new Uint8ClampedArray(400) };
const markers = detector.detect(mockImageData);
console.log(markers);
