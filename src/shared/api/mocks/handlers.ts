import { delay, http, HttpResponse } from 'msw'
import { DEFAULT_RADIUS_M, distanceMeters } from '../../lib/geo'
import { PetType, type Place } from '../generated/pawmap'
import { MOCK_PLACES } from './data'

// openapi.yaml의 /api/places, /api/places/{id} 동작을 흉내 내는 목업 핸들러.
export const handlers = [
  http.get('*/api/places', async ({ request }) => {
    const url = new URL(request.url)
    const lat = Number(url.searchParams.get('lat'))
    const lng = Number(url.searchParams.get('lng'))
    if (!url.searchParams.has('lat') || !url.searchParams.has('lng') || Number.isNaN(lat) || Number.isNaN(lng)) {
      return new HttpResponse(null, { status: 400 })
    }
    const radius = Number(url.searchParams.get('radius') ?? DEFAULT_RADIUS_M)
    const petType = url.searchParams.get('petType')
    if (petType !== null && !Object.values(PetType).includes(petType as PetType)) {
      return new HttpResponse(null, { status: 400 })
    }

    const result = MOCK_PLACES.filter((p) => distanceMeters({ lat, lng }, p) <= radius)
      .filter((p) => petType === null || p.allowedPets.includes(petType as PetType))
      .sort((a, b) => distanceMeters({ lat, lng }, a) - distanceMeters({ lat, lng }, b))

    await delay(150)
    return HttpResponse.json<Place[]>(result)
  }),

  http.get('*/api/places/:id', async ({ params }) => {
    const place = MOCK_PLACES.find((p) => p.id === Number(params.id))
    await delay(100)
    if (!place) return new HttpResponse(null, { status: 404 })
    return HttpResponse.json<Place>(place)
  }),
]
