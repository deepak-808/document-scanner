"use client"

import type React from "react"
import { useRef, useEffect, useState, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"

declare global {
  interface Window {
    cv: any
  }
}

interface Point {
  x: number
  y: number
}

interface DetectedDocument {
  corners: Point[]
  confidence: number
  isStable: boolean
}

const DocumentScanner: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const captureCanvasRef = useRef<HTMLCanvasElement>(null)
  const [isScanning, setIsScanning] = useState(false)
  const [detectedDoc, setDetectedDoc] = useState<DetectedDocument | null>(null)
  const [capturedImage, setCapturedImage] = useState<string | null>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [stabilityCount, setStabilityCount] = useState(0)
  const [opencvReady, setOpencvReady] = useState(false)
  const [cameraError, setCameraError] = useState<string | null>(null)
  const animationFrameRef = useRef<number>()

  useEffect(() => {
    const loadOpenCV = () => {
      if (window.cv && window.cv.Mat) {
        console.log("[v0] OpenCV.js already loaded")
        setOpencvReady(true)
        return
      }

      const script = document.createElement("script")
      script.src = "https://cdn.jsdelivr.net/npm/opencv.js@1.2.1/opencv.js"
      script.async = true

      script.onload = () => {
        console.log("[v0] OpenCV.js script loaded, waiting for initialization...")

        let attempts = 0
        const maxAttempts = 100 // 10 seconds max wait

        const checkOpenCV = () => {
          attempts++

          if (window.cv && window.cv.Mat && typeof window.cv.imread === "function") {
            console.log("[v0] OpenCV.js ready!")
            setOpencvReady(true)
          } else if (attempts < maxAttempts) {
            setTimeout(checkOpenCV, 100)
          } else {
            console.error("[v0] OpenCV.js failed to initialize after timeout")
            setCameraError("Failed to load OpenCV.js. Please refresh the page and try again.")
          }
        }

        setTimeout(checkOpenCV, 500)
      }

      script.onerror = (error) => {
        console.error("[v0] Failed to load OpenCV.js:", error)
        setCameraError("Failed to load OpenCV.js library. Please check your internet connection and try again.")
      }

      try {
        document.head.appendChild(script)
      } catch (error) {
        console.error("[v0] Error adding OpenCV script:", error)
        setCameraError("Failed to load required libraries. Please refresh the page.")
      }
    }

    loadOpenCV()
  }, [])

  const startCamera = async () => {
    try {
      console.log("[v0] Attempting to access camera...")
      setCameraError(null)

      const devices = await navigator.mediaDevices.enumerateDevices()
      const videoDevices = devices.filter((device) => device.kind === "videoinput")
      console.log("[v0] Available video devices:", videoDevices.length)

      if (videoDevices.length === 0) {
        throw new Error("No camera devices found on this system")
      }

      let mediaStream: MediaStream | null = null

      const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
      console.log("[v0] Is mobile device:", isMobile)

      const configs = [
        { video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } } },
        { video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } } },
        { video: { width: { ideal: 1280 }, height: { ideal: 720 } } },
        { video: true },
      ]

      for (const config of configs) {
        try {
          console.log("[v0] Trying camera config:", config)
          mediaStream = await navigator.mediaDevices.getUserMedia(config)
          console.log("[v0] Camera accessed successfully with config:", config)
          break
        } catch (error) {
          console.log("[v0] Camera config failed:", error)
          continue
        }
      }

      if (!mediaStream) {
        throw new Error("Unable to access any camera configuration")
      }

      if (videoRef.current) {
        console.log("[v0] Setting video source...")
        videoRef.current.srcObject = mediaStream

        videoRef.current.onloadedmetadata = () => {
          console.log("[v0] Video metadata loaded")
          console.log("[v0] Video dimensions:", videoRef.current?.videoWidth, "x", videoRef.current?.videoHeight)
        }

        await videoRef.current.play()
        console.log("[v0] Video playing successfully")

        setStream(mediaStream)
        setIsScanning(true)
      }
    } catch (error) {
      console.error("[v0] Error accessing camera:", error)

      let errorMessage = "Unable to access camera. "
      if (error instanceof Error) {
        if (error.name === "NotFoundError" || error.message.includes("No camera devices")) {
          errorMessage = "No camera found on this device. Please connect a camera and try again."
        } else if (error.name === "NotAllowedError") {
          errorMessage = "Camera permission denied. Please allow camera access in your browser settings and try again."
        } else if (error.name === "NotReadableError") {
          errorMessage =
            "Camera is already in use by another application. Please close other apps using the camera and try again."
        } else {
          errorMessage += `Error: ${error.message}`
        }
      }

      setCameraError(errorMessage)
    }
  }

  const stopCamera = () => {
    if (stream) {
      stream.getTracks().forEach((track) => track.stop())
      setStream(null)
    }
    setIsScanning(false)
    setCameraError(null)
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current)
    }
  }

  const findDocumentWithOpenCV = (canvas: HTMLCanvasElement): Point[] | null => {
    if (!window.cv || !opencvReady || typeof window.cv.imread !== "function") {
      console.log("[v0] OpenCV not ready for processing")
      return null
    }

    const cv = window.cv
    let src, gray, blur, thresh, contours, hierarchy

    try {
      console.log("[v0] Starting OpenCV document detection")

      src = cv.imread(canvas)
      gray = new cv.Mat()
      blur = new cv.Mat()
      thresh = new cv.Mat()
      contours = new cv.MatVector()
      hierarchy = new cv.Mat()

      cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY)

      cv.GaussianBlur(gray, blur, new cv.Size(5, 5), 0)

      cv.adaptiveThreshold(blur, thresh, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY, 11, 2)

      cv.findContours(thresh, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE)

      let largestContour = null
      let maxArea = 0

      for (let i = 0; i < contours.size(); i++) {
        const contour = contours.get(i)
        const area = cv.contourArea(contour)

        if (area > maxArea && area > canvas.width * canvas.height * 0.1) {
          maxArea = area
          largestContour = contour
        }
      }

      if (largestContour) {
        const epsilon = 0.02 * cv.arcLength(largestContour, true)
        const approx = new cv.Mat()
        cv.approxPolyDP(largestContour, approx, epsilon, true)

        if (approx.rows === 4) {
          const corners: Point[] = []
          for (let i = 0; i < 4; i++) {
            const point = approx.data32S.slice(i * 2, i * 2 + 2)
            corners.push({ x: point[0], y: point[1] })
          }

          const orderedCorners = orderCorners(corners)
          approx.delete()

          console.log("[v0] Document detected with corners:", orderedCorners)
          return orderedCorners
        }
        approx.delete()
      }

      return null
    } catch (error) {
      console.error("[v0] OpenCV processing error:", error)
      setCameraError("Error processing image. Please try again.")
      return null
    } finally {
      try {
        if (src) src.delete()
        if (gray) gray.delete()
        if (blur) blur.delete()
        if (thresh) thresh.delete()
        if (contours) contours.delete()
        if (hierarchy) hierarchy.delete()
      } catch (cleanupError) {
        console.error("[v0] Error cleaning up OpenCV matrices:", cleanupError)
      }
    }
  }

  const orderCorners = (corners: Point[]): Point[] => {
    const centerX = corners.reduce((sum, p) => sum + p.x, 0) / 4
    const centerY = corners.reduce((sum, p) => sum + p.y, 0) / 4

    const sortedCorners = corners
      .map((corner) => ({
        ...corner,
        angle: Math.atan2(corner.y - centerY, corner.x - centerX),
      }))
      .sort((a, b) => a.angle - b.angle)

    let topLeftIndex = 0
    let minSum = sortedCorners[0].x + sortedCorners[0].y

    for (let i = 1; i < 4; i++) {
      const sum = sortedCorners[i].x + sortedCorners[i].y
      if (sum < minSum) {
        minSum = sum
        topLeftIndex = i
      }
    }

    const ordered: Point[] = []
    for (let i = 0; i < 4; i++) {
      const index = (topLeftIndex + i) % 4
      ordered.push({ x: sortedCorners[index].x, y: sortedCorners[index].y })
    }

    return ordered
  }

  const isDetectionStable = (newCorners: Point[], prevCorners: Point[] | null): boolean => {
    if (!prevCorners) return false

    const threshold = 15 // pixels
    for (let i = 0; i < 4; i++) {
      const dx = Math.abs(newCorners[i].x - prevCorners[i].x)
      const dy = Math.abs(newCorners[i].y - prevCorners[i].y)
      if (dx > threshold || dy > threshold) {
        return false
      }
    }
    return true
  }

  const processFrame = useCallback(() => {
    if (!videoRef.current || !canvasRef.current || !isScanning || !opencvReady) return

    const video = videoRef.current
    const canvas = canvasRef.current
    const ctx = canvas.getContext("2d")

    if (!ctx || video.videoWidth === 0) {
      animationFrameRef.current = requestAnimationFrame(processFrame)
      return
    }

    canvas.width = video.videoWidth
    canvas.height = video.videoHeight

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)

    const corners = findDocumentWithOpenCV(canvas)

    if (corners && corners.length === 4) {
      const isStable = isDetectionStable(corners, detectedDoc?.corners || null)

      setDetectedDoc((prev) => {
        const newDoc = {
          corners,
          confidence: 0.9,
          isStable,
        }

        if (isStable) {
          setStabilityCount((count) => {
            const newCount = count + 1
            if (newCount >= 45) {
              captureDocument(corners)
              return 0
            }
            return newCount
          })
        } else {
          setStabilityCount(0)
        }

        return newDoc
      })

      ctx.strokeStyle = isStable ? "#00ff00" : "#ffff00"
      ctx.lineWidth = 4
      ctx.shadowColor = "rgba(0,0,0,0.5)"
      ctx.shadowBlur = 2

      corners.forEach((corner, index) => {
        const size = 30
        ctx.strokeRect(corner.x - size / 2, corner.y - size / 2, size, size)

        ctx.beginPath()
        ctx.arc(corner.x, corner.y, 8, 0, 2 * Math.PI)
        ctx.fillStyle = isStable ? "#00ff00" : "#ffff00"
        ctx.fill()
        ctx.stroke()
      })

      ctx.beginPath()
      ctx.moveTo(corners[0].x, corners[0].y)
      corners.forEach((corner) => ctx.lineTo(corner.x, corner.y))
      ctx.closePath()
      ctx.stroke()

      if (isStable) {
        const progress = stabilityCount / 45
        ctx.fillStyle = "rgba(0, 255, 0, 0.8)"
        ctx.fillRect(10, 10, 300, 40)
        ctx.fillStyle = "rgba(0, 200, 0, 0.6)"
        ctx.fillRect(15, 15, 290 * progress, 30)
        ctx.fillStyle = "#ffffff"
        ctx.font = "bold 16px Arial"
        ctx.fillText(`Capturing in ${((45 - stabilityCount) / 30).toFixed(1)}s`, 20, 32)
      }
    } else {
      setDetectedDoc(null)
      setStabilityCount(0)
    }

    animationFrameRef.current = requestAnimationFrame(processFrame)
  }, [isScanning, detectedDoc, stabilityCount, opencvReady])

  const captureDocument = (corners: Point[]) => {
    if (
      !videoRef.current ||
      !captureCanvasRef.current ||
      !window.cv ||
      !opencvReady ||
      typeof window.cv.imread !== "function"
    ) {
      console.error("[v0] Cannot capture - OpenCV not ready")
      setCameraError("OpenCV not ready for capture. Please try again.")
      return
    }

    const cv = window.cv
    const video = videoRef.current
    const canvas = captureCanvasRef.current
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    const outputWidth = 800
    const outputHeight = 1131
    canvas.width = outputWidth
    canvas.height = outputHeight

    let src, dst, srcPoints, dstPoints, M

    try {
      console.log("[v0] Starting document capture with OpenCV")

      const tempCanvas = document.createElement("canvas")
      tempCanvas.width = video.videoWidth
      tempCanvas.height = video.videoHeight
      const tempCtx = tempCanvas.getContext("2d")!
      tempCtx.drawImage(video, 0, 0)

      src = cv.imread(tempCanvas)
      dst = new cv.Mat()

      srcPoints = cv.matFromArray(4, 1, cv.CV_32FC2, [
        corners[0].x,
        corners[0].y,
        corners[1].x,
        corners[1].y,
        corners[2].x,
        corners[2].y,
        corners[3].x,
        corners[3].y,
      ])

      dstPoints = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, outputWidth, 0, outputWidth, outputHeight, 0, outputHeight])

      M = cv.getPerspectiveTransform(srcPoints, dstPoints)

      cv.warpPerspective(src, dst, M, new cv.Size(outputWidth, outputHeight))

      cv.imshow(canvas, dst)

      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
      enhanceDocumentImage(imageData)
      ctx.putImageData(imageData, 0, 0)

      const dataURL = canvas.toDataURL("image/png", 0.95)
      setCapturedImage(dataURL)

      console.log("[v0] Document captured successfully")

      stopCamera()
    } catch (error) {
      console.error("[v0] Perspective correction error:", error)
      setCameraError("Error capturing document. Please try again.")
    } finally {
      try {
        if (src) src.delete()
        if (dst) dst.delete()
        if (srcPoints) srcPoints.delete()
        if (dstPoints) dstPoints.delete()
        if (M) M.delete()
      } catch (cleanupError) {
        console.error("[v0] Error cleaning up capture matrices:", cleanupError)
      }
    }
  }

  const enhanceDocumentImage = (imageData: ImageData) => {
    const data = imageData.data
    const width = imageData.width
    const height = imageData.height

    for (let i = 0; i < data.length; i += 4) {
      const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]

      let enhanced = gray

      if (gray < 128) {
        enhanced = Math.max(0, gray * 0.7)
      } else {
        enhanced = Math.min(255, gray * 1.2 + 30)
      }

      enhanced = Math.min(255, Math.max(0, enhanced))

      data[i] = enhanced
      data[i + 1] = enhanced
      data[i + 2] = enhanced
    }
  }

  useEffect(() => {
    if (isScanning && videoRef.current) {
      const video = videoRef.current
      const handleLoadedMetadata = () => {
        animationFrameRef.current = requestAnimationFrame(processFrame)
      }

      video.addEventListener("loadedmetadata", handleLoadedMetadata)
      return () => {
        video.removeEventListener("loadedmetadata", handleLoadedMetadata)
        if (animationFrameRef.current) {
          cancelAnimationFrame(animationFrameRef.current)
        }
      }
    }
  }, [isScanning, processFrame])

  useEffect(() => {
    return () => {
      stopCamera()
    }
  }, [])

  return (
    <div className="max-w-4xl mx-auto p-4">
      <Card className="p-6">
        <div className="space-y-4">
          {!isScanning && !capturedImage && (
            <div className="text-center">
              <h2 className="text-2xl font-semibold mb-4">Document Scanner</h2>
              <p className="text-gray-600 mb-6">
                Hold an A4 paper sheet in front of the camera. The system will automatically detect and capture it using
                OpenCV.js.
              </p>

              <div className="mb-4 space-y-2">
                <div className={`text-sm ${opencvReady ? "text-green-600" : "text-yellow-600"}`}>
                  OpenCV.js: {opencvReady ? "✓ Ready" : "⏳ Loading..."}
                </div>
                {cameraError && <div className="text-red-600 text-sm bg-red-50 p-3 rounded-lg">{cameraError}</div>}
              </div>

              <Button onClick={startCamera} size="lg" disabled={!opencvReady}>
                {opencvReady ? "Start Scanning" : "Loading OpenCV..."}
              </Button>
            </div>
          )}

          {isScanning && (
            <div className="space-y-4">
              <div className="relative flex justify-center">
                <div className="relative">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full max-w-2xl rounded-lg"
                    style={{ maxHeight: "70vh", display: "block" }}
                  />
                  <canvas
                    ref={canvasRef}
                    className="absolute top-0 left-0 w-full h-full pointer-events-none rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-center space-x-4">
                <Button onClick={stopCamera} variant="outline">
                  Stop Scanning
                </Button>
                {detectedDoc && (
                  <Button onClick={() => captureDocument(detectedDoc.corners)} disabled={!detectedDoc.isStable}>
                    Capture Now
                  </Button>
                )}
              </div>

              <div className="text-center text-sm text-gray-600">
                <p>Position the document within the frame</p>
                <p>Green borders indicate stable detection with OpenCV</p>
                {detectedDoc?.isStable && (
                  <p className="text-green-600 font-semibold">Document detected! Auto-capturing...</p>
                )}
              </div>
            </div>
          )}

          {capturedImage && (
            <div className="space-y-4">
              <h3 className="text-xl font-semibold text-center">Captured Document</h3>
              <div className="flex justify-center">
                <img
                  src={capturedImage || "/placeholder.svg"}
                  alt="Captured document"
                  className="max-w-md border rounded-lg shadow-lg"
                />
              </div>
              <div className="flex justify-center space-x-4">
                <Button
                  onClick={() => {
                    setCapturedImage(null)
                    startCamera()
                  }}
                >
                  Scan Another
                </Button>
                <Button
                  onClick={() => {
                    const link = document.createElement("a")
                    link.download = `document-${Date.now()}.png`
                    link.href = capturedImage
                    link.click()
                  }}
                  variant="outline"
                >
                  Download
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>

      <canvas ref={captureCanvasRef} className="hidden" />
    </div>
  )
}

export default DocumentScanner
