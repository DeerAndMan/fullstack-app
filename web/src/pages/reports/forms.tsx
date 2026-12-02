import { useState } from "react";
import { Alert, AutoComplete, Button, Form, Input, Modal } from "antd";
import { useMutation } from "@tanstack/react-query";
import { researchError } from "../research/research-data";
import { editReport, uploadReport, type BankReport, type Metadata } from "./data";

export function ImportReports({
  folder,
  categories,
  close,
  saved,
}: {
  folder: { id: number; path: string };
  categories: string[];
  close: () => void;
  saved: (id: number) => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [category, setCategory] = useState("");
  const [progress, setProgress] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const job = useMutation({
    mutationFn: async () => {
      const failed: File[] = [];
      const messages: string[] = [];
      setErrors([]);
      for (const [i, file] of files.entries()) {
        setProgress(`正在导入 ${i + 1} / ${files.length} · ${file.name}`);
        try {
          if (file.size > 19 * 1024 * 1024) throw new Error("超过 19 MiB");
          const row = await uploadReport(file, category.trim(), folder.id);
          saved(row.id);
        } catch (error) {
          failed.push(file);
          messages.push(`${file.name} · ${researchError(error, "导入失败")}`);
        }
      }
      setProgress("");
      if (!failed.length) close();
      else {
        setFiles(failed);
        setErrors(messages);
      }
    },
  });
  return (
    <Modal
      open
      title="导入研报"
      onCancel={close}
      closable={!job.isPending}
      maskClosable={!job.isPending}
      keyboard={!job.isPending}
      footer={
        <>
          <Button disabled={job.isPending} onClick={close}>
            取消
          </Button>
          <Button
            type="primary"
            disabled={!files.length}
            loading={job.isPending}
            onClick={() => job.mutate()}
          >
            {errors.length ? "重试失败文件" : "导入并提炼"}
          </Button>
        </>
      }
    >
      <Form layout="vertical">
        <Form.Item label="保存位置">研报库 / {folder.path || "根目录"}</Form.Item>
        <Form.Item
          label="研报文件"
          extra="可多选 PDF，每份最多 19 MiB。原件上传至缤纷云 S4，正文交给 DeepSeek 提炼。"
        >
          <input
            aria-label="研报文件"
            type="file"
            accept=".pdf,application/pdf"
            multiple
            disabled={job.isPending}
            onChange={e => {
              setFiles(Array.from(e.target.files ?? []));
              setErrors([]);
            }}
          />
        </Form.Item>
        <Form.Item label="归入分类">
          <AutoComplete
            filterOption={(input, option) => !!option?.value.includes(input)}
            aria-label="归入分类"
            placeholder="自动分类，也可输入新分类"
            options={categories.map(value => ({ value }))}
            value={category}
            onChange={setCategory}
            maxLength={60}
            disabled={job.isPending}
          />
        </Form.Item>
      </Form>
      {progress && <p role="status">{progress}</p>}
      {errors.length > 0 && (
        <Alert
          type="error"
          message="部分文件未导入"
          description={errors.map(e => (
            <div key={e}>{e}</div>
          ))}
        />
      )}
    </Modal>
  );
}

export function EditReport({
  report,
  categories,
  close,
  saved,
}: {
  report: BankReport;
  categories: string[];
  close: () => void;
  saved: () => void;
}) {
  const [form] = Form.useForm<Metadata>();
  const job = useMutation({
    mutationFn: (meta: Metadata) => editReport(report.id, meta),
    onSuccess: () => {
      saved();
      close();
    },
  });
  return (
    <Modal
      open
      title="编辑研报索引"
      okText="保存"
      cancelText="取消"
      confirmLoading={job.isPending}
      onOk={() => form.submit()}
      onCancel={close}
    >
      <Form form={form} layout="vertical" initialValues={report} onFinish={values => job.mutate(values)}>
        <Form.Item label="研报标题" name="title" rules={[{ required: true, whitespace: true }]}>
          <Input maxLength={255} />
        </Form.Item>
        <Form.Item label="研究机构" name="institution">
          <Input maxLength={100} />
        </Form.Item>
        <Form.Item label="出版日期" name="published">
          <Input type="date" />
        </Form.Item>
        <Form.Item label="分类" name="category">
          <AutoComplete
            filterOption={(input, option) => !!option?.value.includes(input)}
            options={categories.map(value => ({ value }))}
            placeholder={report.suggestedCategory || "输入新分类"}
            maxLength={60}
          />
        </Form.Item>
      </Form>
      {job.isError && <Alert type="error" message={researchError(job.error, "保存失败")} />}
    </Modal>
  );
}
