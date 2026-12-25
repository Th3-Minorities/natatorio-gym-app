import type { UserProfile } from './UserApp'

/** The address of the person's photo; a new photo gets a new address, so the browser does not show the old one. */
export function userPhotoUrl(profile: UserProfile | null) {
  return profile?.photo_id ? `/api/user/photo?v=${profile.photo_id}` : '/api/user/photo'
}
