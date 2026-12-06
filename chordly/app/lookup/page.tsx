import { Suspense } from 'react';
import { LookupSong } from '@/components/lookup-song';
export default function LookupPage(){return <Suspense fallback={<main className="lookupPage wrap"><h1>ค้นหาคอร์ดเพลง</h1><p role="status">กำลังเปิดเครื่องมือค้นหา…</p></main>}><LookupSong/></Suspense>}
