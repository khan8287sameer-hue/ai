import { AcademyLessonView } from "@/components/academy/academy-lesson-view";

export const instant = false;

export default async function AcademyLessonPage({
  params,
}: {
  params: Promise<{ moduleId: string; lessonId: string }>;
}) {
  const { moduleId, lessonId } = await params;
  return <AcademyLessonView moduleId={moduleId} lessonId={lessonId} />;
}
