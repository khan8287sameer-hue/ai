import { AcademyModuleView } from "@/components/academy/academy-module-view";

export const instant = false;

export default async function AcademyModulePage({
  params,
}: {
  params: Promise<{ moduleId: string }>;
}) {
  const { moduleId } = await params;
  return <AcademyModuleView moduleId={moduleId} />;
}
