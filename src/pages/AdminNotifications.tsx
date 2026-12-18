import { useState } from 'react'
import {
  App as AntApp,
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Radio,
  Select,
  Typography,
} from 'antd'
import { BellOutlined, SendOutlined } from '@ant-design/icons'
import { adminSendNotification } from '../api/admin'

type SendTarget = 'all' | 'user'

interface SendNotificationForm {
  target: SendTarget
  userId?: number
  type: string
  title: string
  content?: string
  link?: string
}

const TYPE_OPTIONS = [
  { value: 'system', label: '系统通知' },
  { value: 'announcement', label: '公告' },
  { value: 'update', label: '功能更新' },
  { value: 'activity', label: '活动' },
]

export default function AdminNotifications() {
  const [loading, setLoading] = useState(false)
  const [form] = Form.useForm<SendNotificationForm>()
  const { message, modal } = AntApp.useApp()
  const target = Form.useWatch('target', form) ?? 'all'

  const doSend = async (values: SendNotificationForm) => {
    setLoading(true)
    try {
      const result = await adminSendNotification({
        userId: values.target === 'user' ? values.userId : undefined,
        type: values.type,
        title: values.title.trim(),
        content: values.content?.trim() || undefined,
        link: values.link?.trim() || undefined,
      })
      message.success(`通知已发送，共 ${result.sent} 位用户收到`)
      form.setFieldsValue({ title: '', content: '', link: '' })
    } catch (e) {
      message.error((e as Error).message || '发送失败')
    } finally {
      setLoading(false)
    }
  }

  const onFinish = (values: SendNotificationForm) => {
    if (values.target === 'all') {
      modal.confirm({
        title: '发送给全体用户？',
        content: `「${values.title.trim()}」将推送到所有用户的通知铃铛，发送后无法撤回。`,
        okText: '确认发送',
        cancelText: '取消',
        onOk: () => doSend(values),
      })
      return
    }
    void doSend(values)
  }

  return (
    <div className="admin-page admin-notifications">
      <div className="admin-password__intro">
        <div className="admin-password__icon">
          <BellOutlined />
        </div>
        <h2>发送通知</h2>
        <Typography.Paragraph type="secondary">
          通知会出现在用户顶栏的铃铛里，未读时显示朱砂角标。
        </Typography.Paragraph>
      </div>

      <Card className="admin-page__panel admin-password__card">
        <Form
          layout="vertical"
          form={form}
          onFinish={onFinish}
          size="large"
          style={{ marginTop: 8 }}
          initialValues={{ target: 'all', type: 'system' }}
        >
          <Form.Item name="target" label="发送对象">
            <Radio.Group>
              <Radio value="all">全体用户</Radio>
              <Radio value="user">指定用户</Radio>
            </Radio.Group>
          </Form.Item>

          {target === 'user' ? (
            <Form.Item
              name="userId"
              label="用户 ID"
              rules={[{ required: true, message: '请输入用户 ID' }]}
            >
              <InputNumber
                min={1}
                precision={0}
                placeholder="例如 1"
                style={{ width: '100%' }}
              />
            </Form.Item>
          ) : null}

          <Form.Item
            name="type"
            label="通知类型"
            rules={[{ required: true, message: '请选择通知类型' }]}
          >
            <Select options={TYPE_OPTIONS} />
          </Form.Item>

          <Form.Item
            name="title"
            label="标题"
            rules={[
              { required: true, message: '请输入标题' },
              { max: 200, message: '标题最多 200 字' },
            ]}
          >
            <Input placeholder="例如：音乐页新增听歌报告" maxLength={200} showCount />
          </Form.Item>

          <Form.Item
            name="content"
            label="内容（可选）"
            rules={[{ max: 2000, message: '内容最多 2000 字' }]}
          >
            <Input.TextArea
              placeholder="补充说明，列表里最多显示两行"
              maxLength={2000}
              showCount
              autoSize={{ minRows: 3, maxRows: 8 }}
            />
          </Form.Item>

          <Form.Item
            name="link"
            label="跳转链接（可选）"
            rules={[{ max: 500, message: '链接最多 500 字' }]}
          >
            <Input placeholder="站内路径如 /music，或完整网址" maxLength={500} />
          </Form.Item>

          <Form.Item style={{ marginBottom: 0, marginTop: 32 }}>
            <Button
              type="primary"
              htmlType="submit"
              loading={loading}
              block
              icon={<SendOutlined />}
            >
              发送通知
            </Button>
          </Form.Item>
        </Form>
      </Card>

      <Typography.Text type="secondary" className="admin-password__hint">
        全体发送会逐用户落库，用户较多时请稍候，勿重复点击。
      </Typography.Text>
    </div>
  )
}
