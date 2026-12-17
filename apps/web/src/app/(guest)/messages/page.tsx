'use client';
import { Protected } from '@/components/protected';
import { Inbox } from '@/components/inbox';

export default function Messages() {
  return (
    <Protected>
      <Inbox />
    </Protected>
  );
}
