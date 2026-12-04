# 创擎工作台的设计依据

| 参照 | 应用于本项目 |
| --- | --- |
| [Linear 的项目规划](https://linear.app/plan) | 紧凑的全局导航、项目层级、阶段状态与任务详情之间的直接跳转。 |
| [Notion Projects](https://www.notion.com/product/projects) | 同一项目内切换工作视图，在规划、执行、文件和团队工作之间保留共同上下文。 |
| [Paperclip](https://github.com/paperclipai/paperclip) | 沿用现有路由、公司范围、React Query、原生组件及任务、员工、审批、成果和设置页面。 |

中文信息架构、森林绿品牌标志、工作台布局和交互为本项目新增。山形封面为本次原创生成的纸雕地形图，图片仅用于品牌展示。网站参考仅用于研究交互和版式。

玻璃工作台参考用户提供的 Glassy Dashboard 示例。左侧悬浮导航默认显示六个业务图标，悬停展开名称；拖动入口可排序，拖动顶部手柄可上下定位。排序复用项目已有的 dnd-kit。室内背景沿用示例注明的 GoodLifeConstruction 摄影，存放在 `ui/public/opc/studio.jpg`，可本地加载。[摄影来源](https://unsplash.com/photos/e0oJLc5FYsg)
