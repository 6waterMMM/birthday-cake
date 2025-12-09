import React, { useEffect, useRef, useState } from 'react';
import { FilesetResolver, GestureRecognizer, DrawingUtils } from '@mediapipe/tasks-vision';
import { useStore } from '../store';
import { GestureType } from '../types';

const VisionController: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [loading, setLoading] = useState(true);
  const { setGesture, setHandPosition, setRotationOffset } = useStore();
  
  // Refs for loop management to avoid closure staleness
  const gestureRecognizerRef = useRef<GestureRecognizer | null>(null);
  const requestRef = useRef<number>();
  const lastVideoTime = useRef<number>(-1);

  useEffect(() => {
    let recognizer: GestureRecognizer;

    const setup = async () => {
      const vision = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.0/wasm"
      );
      
      recognizer = await GestureRecognizer.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task",
          delegate: "GPU"
        },
        runningMode: "VIDEO",
        numHands: 1
      });
      
      gestureRecognizerRef.current = recognizer;
      setLoading(false);
      startWebcam();
    };

    setup();

    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
      if (gestureRecognizerRef.current) gestureRecognizerRef.current.close();
    };
  }, []);

  const startWebcam = async () => {
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.addEventListener('loadeddata', predictWebcam);
        }
      } catch (err) {
        console.error("Webcam error:", err);
      }
    }
  };

  const predictWebcam = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const recognizer = gestureRecognizerRef.current;

    if (!video || !canvas || !recognizer) return;

    if (video.currentTime !== lastVideoTime.current) {
      lastVideoTime.current = video.currentTime;
      const results = recognizer.recognizeForVideo(video, Date.now());

      // Draw helpers (optional, good for feedback)
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        // We can use DrawingUtils here if we want to visualize landmarks
        // But for aesthetic reasons, we might hide the canvas or make it small
      }

      // Logic
      if (results.gestures.length > 0) {
        const categoryName = results.gestures[0][0].categoryName;
        const handLandmarks = results.landmarks[0];
        
        // Calculate hand center (average of all points, or just use wrist/palm)
        // Wrist is index 0, Middle Finger MCP is 9. Let's average 0, 5, 17
        const wrist = handLandmarks[0];
        const indexTip = handLandmarks[8];
        const thumbTip = handLandmarks[4];

        // 1. Detect Gesture Type
        let detectedGesture = GestureType.NONE;

        if (categoryName === 'Closed_Fist') {
          detectedGesture = GestureType.FIST;
        } else if (categoryName === 'Open_Palm') {
          detectedGesture = GestureType.OPEN_PALM;
        } else {
           // Manual Pinch Detection: Distance between Index Tip (8) and Thumb Tip (4)
           const dx = indexTip.x - thumbTip.x;
           const dy = indexTip.y - thumbTip.y;
           const dist = Math.sqrt(dx*dx + dy*dy);
           
           if (dist < 0.05) {
             detectedGesture = GestureType.PINCH;
           } else {
             detectedGesture = GestureType.POINTING; // Default generic tracking
           }
        }

        setGesture(detectedGesture);

        // 2. Track Position for Rotation (X axis movement)
        // Normalize x from 0..1 to -1..1. Invert X because webcam is mirrored usually
        const normalizedX = (wrist.x - 0.5) * 2; 
        const normalizedY = -(wrist.y - 0.5) * 2; // Y up is positive in 3D
        
        setHandPosition(normalizedX, normalizedY);
        
        // If hand is moving horizontally significantly, add rotation torque
        // Simple heuristic: if x is far from center
        if (Math.abs(normalizedX) > 0.2) {
             setRotationOffset(normalizedX * 0.02);
        }
      } else {
        setGesture(GestureType.NONE);
      }
    }

    requestRef.current = requestAnimationFrame(predictWebcam);
  };

  return (
    <div className="fixed bottom-4 right-4 z-50 w-32 h-24 rounded-lg overflow-hidden border-2 border-gold opacity-80 bg-black">
        {loading && <div className="absolute inset-0 flex items-center justify-center text-xs text-white">Loading AI...</div>}
        <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover transform -scale-x-100" />
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full transform -scale-x-100" />
    </div>
  );
};

export default VisionController;