import DocumentScanner from "@/components/document-scanner"

export default function Home() {
  return (
    <main className="min-h-screen bg-gray-100">
      <div className="container mx-auto py-8">
        <h1 className="text-3xl font-bold text-center mb-8">Document Scanner</h1>
        <DocumentScanner />
      </div>
    </main>
  )
}
