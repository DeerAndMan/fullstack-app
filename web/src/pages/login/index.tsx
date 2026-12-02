import { useNavigate } from "react-router-dom";
import { Button, Checkbox, Form, Input } from "antd";
import { FundOutlined } from "@ant-design/icons";
import styles from "./login.module.css";
import { toast } from "react-toastify";
import { setAuthCookie } from "@/utils";
import { useAuthStore } from "@/stores/auth";
import { userApi } from "@/api";

import type { FormProps } from "antd";

type FieldType = {
  username?: string;
  password?: string;
  remember?: string;
};

export const Login = () => {
  const navigator = useNavigate();
  const { setToken, setUser, setRole, setMenuRoles } = useAuthStore();

  const login = (data: FieldType) => {
    if (!data.username || !data.password) return;

    userApi
      .login({ name: data.username.trim(), password: data.password.trim() }, {})
      .then(res => {
        if (res.code === 0 && res.data) {
          setToken(res.data.token.access_token);
          setUser(res.data.user);
          setRole(res.data.role);
          setMenuRoles(res.data.menuRoles);
          setAuthCookie(res.data.token.access_token);
          navigator("/", { replace: true });
        } else {
          toast.error(res.msg);
        }
      })
      .catch(() => {});
  };

  const onFinish: FormProps<FieldType>["onFinish"] = values => {
    login(values);
  };

  const onFinishFailed: FormProps<FieldType>["onFinishFailed"] = errorInfo => {
    console.log("Failed:", errorInfo);
  };

  return (
    <main className={styles.page}>
      <div className={styles.panel}>
        <div className={styles.identity}>
          <FundOutlined aria-hidden="true" />
          <h1>工作台</h1>
        </div>
        <section className={styles.form}>
          <h2>用户登录</h2>
          <Form
            name="basic"
            layout="vertical"
            size="large"
            initialValues={{
              ...((import.meta.env.MODE === "development" || import.meta.env.MODE === "test")
                ? { username: "test_name", password: "112233TT__TT" }
                : {}),
              remember: true,
            }}
            onFinish={onFinish}
            onFinishFailed={onFinishFailed}
          >
            <Form.Item<FieldType>
              label="用户名"
              name="username"
              rules={[{ required: true, message: "请输入用户名!" }]}
              normalize={value => value?.trim()}
            >
              <Input autoComplete="username" />
            </Form.Item>

            <Form.Item<FieldType>
              label="密码"
              name="password"
              rules={[{ required: true, message: "请输入密码!" }]}
              normalize={value => value?.trim()}
            >
              <Input.Password autoComplete="current-password" />
            </Form.Item>

            <Form.Item<FieldType> name="remember" valuePropName="checked">
              <Checkbox>记住我</Checkbox>
            </Form.Item>

            <Form.Item>
              <Button
                type="primary"
                htmlType="submit"
                block
              >
                登录
              </Button>
            </Form.Item>
          </Form>
        </section>
      </div>
    </main>
  );
};

export default Login;
