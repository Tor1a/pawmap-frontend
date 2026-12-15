import { AppLayout } from './AppLayout'
import { ReportedTargetsProvider } from './features/report/ReportedTargets'
import './App.css'

function App() {
  return (
    // "신고함" 기억은 장소를 바꾸거나 상세를 닫아도 남도록 앱 수준에 둔다(설계 v2 5.1).
    <ReportedTargetsProvider>
      <AppLayout />
    </ReportedTargetsProvider>
  )
}

export default App
