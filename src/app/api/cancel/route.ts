import { closeTicket } from '@/lib/patientApi';

export function POST(request: Request) {
  return closeTicket(request, 'cancel');
}
