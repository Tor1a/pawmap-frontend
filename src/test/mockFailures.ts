import { http, HttpResponse } from 'msw'
import { problem, type MockFailure } from '../shared/api/mocks/handlers'
import { server } from './server'

type Method = 'get' | 'post' | 'put' | 'delete'

/**
 * 다음 요청 한 번만 status 응답으로 바꾼다(MSW 표준 덮어쓰기, afterEach의 resetHandlers로 풀린다).
 * 'network'는 연결 실패(HttpResponse.error())다. 예: failOnce('post', '/api/reports', 409)
 * 어느 핸들러에든 쓸 수 있고, 개발 서버용 window.pawmapMock.fail과 응답 모양이 같다.
 */
export function failOnce(method: Method, path: string, failure: MockFailure) {
  server.use(
    http[method](
      `*${path}`,
      ({ request }) => (failure === 'network' ? HttpResponse.error() : problem(request, failure, '테스트가 유도한 오류입니다.')),
      { once: true },
    ),
  )
}
