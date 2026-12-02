import OperableDialog from "@/sections/subscribe/home/operable-dialog";
import HomeTable from "@/sections/subscribe/home/table";

export default function index() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">订阅管理</h1>
        <OperableDialog />
      </div>
      <HomeTable />
    </div>
  );
}
