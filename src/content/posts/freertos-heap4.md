---
title: 'FreeRTOS heap_4 源码分析'
image: /assets/images/post-covers/freertos-heap4.svg
published: 2026-12-18
foldSections: true
description: '跟着一次 100 字节的申请读懂 heap_4.c：为什么扣掉 112 字节，free 怎么找回块头，以及一次大小算对、链表却成环的合并实验。'
category: 嵌入式开发
tags: [ FreeRTOS, STM32, C语言, 内存管理, 源码分析 ]
draft: false
aiPolished: true
passwordEnv: ARTICLE_PASSWORD_7870E3658D841870B0EB545F_B64
---

[FreeRTOS V11.2.0 · heap_4.c 官方源码](https://github.com/FreeRTOS/FreeRTOS-Kernel/blob/V11.2.0/portable/MemMang/heap_4.c)

注意，`heap_4.c` 是 FreeRTOS 内核组件，依赖内核配置、头文件和移植层，并不是一个可以直接使用 GCC 独立运行的 Linux 程序。

------

## 我们接下来如何阅读源码？

虽然整个文件有638行，但不需要从第一行开始逐行阅读。

我会按照内存管理器的工作逻辑带你阅读。

| 阅读顺序 | 源码行号   | 内容                 | 对应我们之前的知识 |
| -------- | ---------- | -------------------- | ------------------ |
| ①        | 90～96     | 内存池定义           | 连续内存空间       |
| ②        | 100～104   | `BlockLink_t`        | `BlockHeader`      |
| ③        | 80～84     | 内存占用标志位       | `used`             |
| ④        | 158～162   | 管理头大小与链表入口 | 对齐、head         |
| ⑤        | 456～503   | `prvHeapInit()`      | 内存池初始化       |
| ⑥        | 173～215   | 申请容量计算         | `round_request()`  |
| ⑦        | 238～266   | 查找空闲内存块       | `find_block()`     |
| ⑧        | 270～300   | 内存块分割           | `split_block()`    |
| ⑨        | 354～395   | `vPortFree()`        | `my_free()`        |
| ⑩        | 504～约565 | 空闲链表插入与合并   | `merge_next()`     |

你会发现，前面我们手写的那些函数，在 FreeRTOS 中基本都能找到对应的设计。

只是 FreeRTOS 的实现更加成熟。

## FreeRTOS 的内存池到底在哪里？

> 本节目标：理解 FreeRTOS 管理的堆内存从哪里来，以及它和我们之前创建的内存池有什么区别。

### 1. 打开源码第90～96行

在 VS Code 中按下：

```
Ctrl + G
```

输入：

```
90
```

就可以直接跳转到指定行。

先重点观察下面两个变量定义形式（省略了部分修饰宏）：

```
extern uint8_t ucHeap[configTOTAL_HEAP_SIZE];
```

以及：

```
static uint8_t ucHeap[configTOTAL_HEAP_SIZE];
```

你会看到它们位于条件编译的不同分支中。

### 2. 回顾我们自己实现的内存池

之前在 Ubuntu 虚拟机中，我们使用：

```
BlockHeader *head = malloc(1024);
```

向系统申请了一片1024字节的连续内存，然后在这片内存中实现自己的内存管理器。

```
Linux 系统内存分配器
          │
          │ malloc(1024)
          ▼
┌──────────────────────────────────┐
│         1024字节内存池            │
└──────────────────────────────────┘
          │
          │ 自己管理
          ▼
   my_malloc / my_free
```

但是 FreeRTOS 通常运行在单片机上。

对于我们熟悉的 STM32，它不需要像我们的教学实验一样，先调用系统 `malloc()` 申请一块内存。

它可以直接定义一个大数组作为内存池。

例如：

```
static uint8_t ucHeap[10240];
```

这就是一片10 KiB的连续内存。

```
STM32 RAM
┌───────────────────────────────┐
│ 全局变量、静态变量等           │
├───────────────────────────────┤
│                               │
│       ucHeap[10240]           │
│                               │
│       FreeRTOS 管理的堆        │
│                               │
├───────────────────────────────┤
│ 其他内存区域                   │
└───────────────────────────────┘
```

上图是帮助理解的示意，具体布局由芯片、链接脚本和工程配置决定。

### 3. `configTOTAL_HEAP_SIZE` 是什么？

你之前使用 FreeRTOS 时，应该见过 `FreeRTOSConfig.h` 文件。

里面可能存在类似配置：

```
#define configTOTAL_HEAP_SIZE  ((size_t)(10 * 1024))
```

它决定了这套内存管理方案可以使用的内存池总大小。

例如：

```
static uint8_t ucHeap[configTOTAL_HEAP_SIZE];
```

经过宏展开后就相当于：

```
static uint8_t ucHeap[10240];
```

后续调用：

```
pvPortMalloc(100);
```

就是从这个大数组所提供的内存空间中寻找合适的区域。

而不是每调用一次 `pvPortMalloc()`，就重新创建一个数组。

### 4. 为什么有一个 `extern` 和一个 `static`？

这里涉及 FreeRTOS 提供的一个配置选项：

```
configAPPLICATION_ALLOCATED_HEAP
```

它允许开发者决定由谁提供这片内存池。

| 配置值 | 内存池由谁提供      | 用途               |
| ------ | ------------------- | ------------------ |
| 0      | `heap_4.c` 内部定义 | 常规使用           |
| 1      | 应用程序自行定义    | 自定义内存放置位置 |

例如，在某些具有多块 SRAM 或外部 SDRAM 的 STM32 工程中，你可能希望将 FreeRTOS 堆放置在指定的内存区域。

此时可以由应用程序定义内存池，并配合编译器和链接脚本指定位置。

`heap_4.c` 中使用 `extern` 声明，就可以引用外部提供的数组。

------

### 5. 接下来重点观察第100～104行

这里是 FreeRTOS 的内存管理头结构体。

对比一下我们之前自己写的：

```
typedef struct BlockHeader
{
    size_t size;
    int used;
    struct BlockHeader *next;
} BlockHeader;
```

你会发现 FreeRTOS 的管理头主要只有两个成员：

```
struct A_BLOCK_LINK *pxNextFreeBlock;
size_t xBlockSize;
```

| 我们的管理头 | FreeRTOS 管理头    |
| ------------ | ------------------ |
| `size`       | `xBlockSize`       |
| `used`       | 没有独立的对应成员 |
| `next`       | `pxNextFreeBlock`  |

这里有两个非常值得学习的设计差异：

1. **FreeRTOS 没有单独定义 `used`，它如何知道一块内存有没有被占用？**
2. **为什么它的指针叫 `pxNextFreeBlock`，而不是 `pxNextBlock`？**

这两个问题正是 `heap_4` 和我们手写分配器的重要区别。

## 为什么 FreeRTOS 的内存管理头没有 `used`？

上一节我们已经看过了 FreeRTOS 的内存池 `ucHeap`，也自己实现过一个简化版的内存管理器。

现在开始真正对照成熟的开源源码，看看 FreeRTOS 的开发者是如何解决我们遇到的问题的。

今天先看第 **80～84 行和第 100～104 行**，不要急着往下看。

------

### 二、回顾我们自己设计的管理头

之前我们设计的管理头大致如下：

```
typedef struct BlockHeader
{
    size_t size;
    int used;
    struct BlockHeader *next;
} BlockHeader;
```

每个成员都有自己的职责。

| 成员   | 作用                     |
| ------ | ------------------------ |
| `size` | 记录数据区容量           |
| `used` | 记录这块内存是否已经分配 |
| `next` | 指向下一个管理头         |

假设现在有三块内存。

```
┌──────────────────────────┐
│ size = 128               │
│ used = 1                 │
│ next ────────────────────┼──┐
├──────────────────────────┤  │
│ 128 字节数据区            │  │
└──────────────────────────┘  │
                              │
┌──────────────────────────┐◄─┘
│ size = 256               │
│ used = 0                 │
│ next ────────────────────┼──┐
├──────────────────────────┤  │
│ 256 字节数据区            │  │
└──────────────────────────┘  │
                              │
┌──────────────────────────┐◄─┘
│ size = 64                │
│ used = 1                 │
│ next = NULL              │
├──────────────────────────┤
│ 64 字节数据区             │
└──────────────────────────┘
```

这种设计没有问题，逻辑也很清晰。

但是它有一个值得优化的地方。

**我们只是想记录一个非零即一的状态，却专门使用了一个 `int` 类型的变量。**

在内存资源有限的 STM32 上，如果有几百个内存块，这部分开销就值得考虑了。

------

### 三、FreeRTOS 是如何设计的？

看官方源码第 100～104 行。

```
typedef struct A_BLOCK_LINK
{
    struct A_BLOCK_LINK * pxNextFreeBlock;
    size_t xBlockSize;
} BlockLink_t;
```

为了方便阅读，我把它改成我们熟悉的排版，含义不变。

```
typedef struct A_BLOCK_LINK
{
    struct A_BLOCK_LINK *pxNextFreeBlock;
    size_t xBlockSize;
} BlockLink_t;
```

对比一下。

| 我们的设计    | FreeRTOS 的设计   | 差异                        |
| ------------- | ----------------- | --------------------------- |
| `BlockHeader` | `BlockLink_t`     | 管理头类型                  |
| `size`        | `xBlockSize`      | FreeRTOS 的块长度包含管理头 |
| `used`        | 没有独立成员      | 使用 `xBlockSize` 的最高位  |
| `next`        | `pxNextFreeBlock` | FreeRTOS 只串联空闲块       |

这里有三个非常重要的设计差异。

1. 如何记录内存是否被占用。
2. 如何定义一块内存的大小。
3. 如何组织内存链表。

我们一个一个解决，今天先解决第一个。

#### 3.1 这样能节省多少内存？

以常见的 32 位 STM32 编译环境为例，假设指针、`size_t`、`int` 都是 4 字节。

我们的设计：

```
size        4 字节
used        4 字节
next        4 字节
─────────────────
合计        12 字节
```

FreeRTOS 的设计：

```
pxNextFreeBlock    4 字节
xBlockSize         4 字节
────────────────────────
合计                8 字节
```

仅看结构体本身，每个管理头就减少了 4 字节。

假设存在 100 个这样的管理头，就能减少 400 字节的结构体开销。

这还没有考虑内存对齐可能带来的额外差异。

不过，FreeRTOS 把 `used` 删除了，靠什么判断内存是否已经被使用？

------

### 四、一个变量能不能同时存储两个信息？

你以前做 STM32 开发时，应该经常见到这样的代码。

```
reg |= (1U << 3);
```

将寄存器的第 3 位设置为 1。

```
reg &= ~(1U << 3);
```

将寄存器的第 3 位清零。

```
if (reg & (1U << 3))
{
    // 第 3 位为 1
}
```

判断寄存器的第 3 位是否为 1。

FreeRTOS 使用的就是相同的思想。

**只不过它操作的不是硬件寄存器，而是一个记录内存块大小的普通变量。**

#### 4.1 假设 `size_t` 是 32 位

那么：

```
size_t xBlockSize;
```

就拥有 32 个二进制位。

```
bit
31 30 29 28                         3  2  1  0
 ↓  ↓  ↓  ↓                         ↓  ↓  ↓  ↓
┌──┬──┬──┬──┬─────────────────────┬──┬──┬──┬──┐
│  │  │  │  │                     │  │  │  │  │
└──┴──┴──┴──┴─────────────────────┴──┴──┴──┴──┘
```

FreeRTOS 将它划分为两部分。

```
 bit31                 bit30 ~ bit0
   ↓                         ↓
┌───────┬───────────────────────────────────────┐
│ 使用位 │              内存块大小                │
└───────┴───────────────────────────────────────┘
  1 bit                   31 bit
```

规定：

- 最高位为 `0`，说明内存块空闲。
- 最高位为 `1`，说明内存块已分配。
- 剩余的 31 位，记录内存块的实际大小。

这就相当于把我们原来的两个变量：

```
size_t size;
int used;
```

合并到了一个变量中：

```
size_t xBlockSize;
```

#### 4.2 举一个具体例子

假设某块内存的总大小为 **160 字节**，包括管理头和数据区。

160 转换成十六进制是：

```
0x000000A0
```

当这块内存空闲时：

```
0 0000000 00000000 00000000 10100000
↑
空闲
```

当这块内存被分配后：

```
1 0000000 00000000 00000000 10100000
↑
已占用
```

对比一下：

| 状态     | `xBlockSize` 原始值 | 实际块大小 |
| -------- | ------------------- | ---------- |
| 空闲     | `0x000000A0`        | 160        |
| 已占用   | `0x800000A0`        | 160        |
| 再次释放 | `0x000000A0`        | 160        |

注意，内存块的实际大小根本没有发生变化。

改变的只有最高位。

这也意味着，以后如果直接读取一个已分配块的 `xBlockSize`，就不能把它直接当作真实的字节数使用了。

必须先排除最高位的影响。

------

## 正式阅读 FreeRTOS 源码

现在看第 80 行。

```
#define heapBLOCK_ALLOCATED_BITMASK \
    ( ( ( size_t ) 1 ) << ( ( sizeof( size_t ) * heapBITS_PER_BYTE ) - 1 ) )
```

第一眼看起来是不是有点复杂？

我们把它拆开。

#### 5.1 什么是 BITMASK？

`BITMASK` 就是**位掩码**。

它的作用是选中我们想操作的二进制位。

例如：

```
#define MASK 0x80000000U
```

对应的二进制：

```
10000000 00000000 00000000 00000000
```

这个掩码只有最高位为 1，其余全部为 0。

因此，我们可以利用它单独操作最高位，而不影响其他位。

#### 5.2 为什么不直接写 `0x80000000`？

因为 FreeRTOS 不只运行在 STM32 上。

假设：

| 平台示例                     | `sizeof(size_t)` | 总位数 | 最高位编号 |
| ---------------------------- | ---------------- | ------ | ---------- |
| 常见 STM32 环境              | 4                | 32     | 31         |
| Ubuntu x86-64                | 8                | 64     | 63         |
| RK3588 的 64 位 Linux 用户态 | 8                | 64     | 63         |

如果直接写死：

```
#define MASK 0x80000000U
```

在 64 位的 `size_t` 上，操作的仍然是第 31 位，而不是第 63 位。

所以 FreeRTOS 需要根据当前平台的数据类型自动计算。

#### 5.3 拆解最高位的计算过程

先看这一部分。

```
sizeof(size_t)
```

得到 `size_t` 占用的字节数。

再看：

```
sizeof(size_t) * heapBITS_PER_BYTE
```

在这里，`heapBITS_PER_BYTE` 为 8。

因此：

```
4 * 8 = 32
```

或者：

```
8 * 8 = 64
```

接下来：

```
(sizeof(size_t) * heapBITS_PER_BYTE) - 1
```

为什么减一？

因为二进制位的编号从 0 开始。

```
32 位：0 ~ 31
64 位：0 ~ 63
```

最后得到：

```
(size_t)1 << 31
```

或者：

```
(size_t)1 << 63
```

所以这一整行代码：

```
#define heapBLOCK_ALLOCATED_BITMASK \
    ( ( ( size_t ) 1 ) << ( ( sizeof( size_t ) * heapBITS_PER_BYTE ) - 1 ) )
```

实际上就是在实现：

```
// 32 位 size_t
0x80000000

// 64 位 size_t
0x8000000000000000
```

#### 5.4 为什么要写 `(size_t)1`？

这一点非常值得学习。

假设直接写：

```
1 << 63
```

这里的 `1` 默认是 `int` 类型。

在我们常见的编译环境中，`int` 只有 32 位。

你让一个 32 位的数左移 63 位，就超出了它的位宽，在 C 语言中属于未定义行为。

而这样写：

```
(size_t)1 << 63
```

在 `size_t` 为 64 位的平台上，先将数字 `1` 转换成 64 位无符号整数，再进行移位，就可以正确得到最高位掩码。

注意下面两种写法的区别：

```
(size_t)(1 << 63)     // 错误：先移位，再转换
((size_t)1 << 63)     // 64 位 size_t 下正确：先转换，再移位
```

**类型转换发生的时机很重要。不能等错误的运算已经发生了，再去转换结果。**

这和之前我们学习指针偏移时遇到的问题很像。

```
(BlockHeader *)data + aligned_request
```

与：

```
(BlockHeader *)(data + aligned_request)
```

括号的位置不同，参与运算的类型不同，最后的结果也就不同了。

------

### 六、剩下的四个宏分别做了什么？

为了让你集中注意力，下面暂时使用：

```
#define MASK 0x80000000U
```

代替官方源码中的长宏名称，并假设 `size_t` 是 32 位。

#### 6.1 判断申请的内存大小是否合法

官方源码第 81 行：

```
#define heapBLOCK_SIZE_IS_VALID( xBlockSize ) \
    ( ( ( xBlockSize ) & heapBLOCK_ALLOCATED_BITMASK ) == 0 )
```

简化后：

```
#define SIZE_IS_VALID(size) (((size) & MASK) == 0)
```

为什么要进行这个判断？

因为最高位已经被拿去保存占用状态了。

原来一个 32 位无符号整数能够表示的最大值是：

```
0xFFFFFFFF
```

现在能够用来记录大小的最大值变成：

```
0x7FFFFFFF
```

假设有人请求：

```
size_t request = 0x80000010U;
```

这个数字的最高位本来就是 1。

如果允许它作为块大小，那么 FreeRTOS 就无法区分这个最高位究竟是大小的一部分，还是占用标志。

因此必须拒绝这种大小。

在官方源码第 238 行，你可以看到实际调用：

```
if( heapBLOCK_SIZE_IS_VALID( xWantedSize ) != 0 )
```

这里检查的是经过相关计算后的申请大小。

注意：

**这个宏只是检查大小是否侵占了标志位，不代表堆中一定存在足够的可用内存，也不是用来检查指针是否合法的。**

#### 6.2 判断一块内存是否已经被分配

官方源码第 82 行：

```
#define heapBLOCK_IS_ALLOCATED( pxBlock ) \
    ( ( ( pxBlock->xBlockSize ) & heapBLOCK_ALLOCATED_BITMASK ) != 0 )
```

简化成普通函数：

```
bool is_allocated(BlockLink_t *block)
{
    return (block->xBlockSize & MASK) != 0;
}
```

假设：

```
block->xBlockSize = 0x800000A0;
```

进行按位与运算：

```
  0x800000A0
& 0x80000000
────────────
  0x80000000
```

结果不等于 0，说明已经分配。

如果是空闲块：

```
  0x000000A0
& 0x80000000
────────────
  0x00000000
```

结果等于 0，说明没有被分配。

对应我们之前的写法就是：

```
if (current->used == 1)
```

------

#### 6.3 将内存块标记为已分配

官方源码第 83 行：

```
#define heapALLOCATE_BLOCK( pxBlock ) \
    ( ( pxBlock->xBlockSize ) |= heapBLOCK_ALLOCATED_BITMASK )
```

简化后：

```
block->xBlockSize |= MASK;
```

运算过程：

```
  0x000000A0
| 0x80000000
────────────
  0x800000A0
```

最高位置 1，其他位保持不变。

相当于我们之前写的：

```
current->used = 1;
```

在官方源码第 310 行，可以看到：

```
heapALLOCATE_BLOCK( pxBlock );
```

这就是 `pvPortMalloc()` 在成功找到并处理内存块之后，标记该块已分配的操作。

------

#### 6.4 将内存块标记为空闲

官方源码第 84 行：

```
#define heapFREE_BLOCK( pxBlock ) \
    ( ( pxBlock->xBlockSize ) &= ~heapBLOCK_ALLOCATED_BITMASK )
```

简化后：

```
block->xBlockSize &= ~MASK;
```

首先将掩码取反：

```
 MASK = 0x80000000
~MASK = 0x7FFFFFFF
```

然后进行按位与运算。

```
  0x800000A0
& 0x7FFFFFFF
────────────
  0x000000A0
```

最高位清零，其他位保持不变。

相当于我们之前写的：

```
current->used = 0;
```

在官方源码第 378 行，可以看到：

```
heapFREE_BLOCK( pxLink );
```

不过要注意，**清除占用标志只是释放操作的一部分。**

后面还需要把这块内存重新加入空闲链表，并尝试和相邻的空闲块合并。

这些我们之前已经自己实现过，后面会对照官方源码重新理解。

------

### 七、如何获得真实的内存块大小？

现在还有一个实际问题。

假设：

```
block->xBlockSize = 0x800000A0;
```

我想知道它的真实大小，但是不想释放它，也不想改变它的占用状态。

应该怎么做？

```
size_t real_size = block->xBlockSize & ~MASK;
```

结果：

```
real_size         = 160
block->xBlockSize = 0x800000A0
```

注意这里没有使用 `&=`。

对比：

```
// 仅仅读取真实大小，不修改原变量
size_t size = block->xBlockSize & ~MASK;
// 修改原变量，清除占用标志
block->xBlockSize &= ~MASK;
```

这是两个完全不同的操作。

------

### 八、本节源码速查表

以后阅读 `heap_4.c` 时，看到这些宏，你可以直接在脑子里翻译成我们之前写过的代码。

| FreeRTOS 写法                   | 我们之前的写法或对应含义   |
| ------------------------------- | -------------------------- |
| `heapBLOCK_ALLOCATED_BITMASK`   | 最高位掩码                 |
| `heapBLOCK_SIZE_IS_VALID(size)` | 检查大小能否用剩余位表示   |
| `heapBLOCK_IS_ALLOCATED(block)` | `block->used == 1`         |
| `heapALLOCATE_BLOCK(block)`     | `block->used = 1`          |
| `heapFREE_BLOCK(block)`         | `block->used = 0`          |
| `block->xBlockSize & ~MASK`     | 取得包含管理头的真实块大小 |

### 九、小结 · FreeRTOS 为什么要这样设计？

你可以把 `xBlockSize` 理解为一张仓库货架上的标签。

我们原来的设计，是给每个货架贴两张标签：

```
第一张：容量 160
第二张：已经使用
```

FreeRTOS 发现，容量标签上还有一个位置可以利用，于是把两张标签合并成了一张。

```
[已使用] [容量 160]
```

读取容量时，忽略第一个位置。

判断是否使用时，只看第一个位置。

分配和释放时，也只修改第一个位置。

这种设计的好处是减少管理信息占用的内存，代价则是牺牲一个能够表示大小的二进制位，同时增加一些位运算。

对于内存资源有限的嵌入式系统，这是一个很有价值的设计取舍。

后续在 EdgeVision Terminal 中，我们也可能遇到图像帧状态、设备状态、错误标志等需要用位运算管理的场景。不过不会因此直接把 FreeRTOS 的内存分配器搬到 Linux 项目中。

------

## 动手实践：改造我们自己的管理头

这次不让你猜输出，直接做一个有实际意义的改造。

假设现在我们将之前的管理头修改为：

```
typedef struct BlockHeader
{
    size_t size;
    struct BlockHeader *next;
} BlockHeader;
```

把原来的 `used` 删除，采用 FreeRTOS 的设计思想。

已经为你提供最高位掩码：

```
#include <stddef.h>
#include <stdbool.h>
#include <limits.h>

#define USED_MASK ((size_t)1 << (sizeof(size_t) * CHAR_BIT - 1))
```

其中 `CHAR_BIT` 定义在 `<limits.h>` 中，表示一个字节包含多少个二进制位，在我们当前的平台上是 8。

请你补全下面四个函数：

```
// 1. 判断内存块是否已使用
bool is_used(const BlockHeader *block)
{

}

// 2. 标记为已使用
void mark_used(BlockHeader *block)
{

}

// 3. 标记为空闲
void mark_free(BlockHeader *block)
{

}

// 4. 获取真实大小，不改变占用状态
size_t get_size(const BlockHeader *block)
{

}
```

**验收要求：**

- 不使用额外的 `used` 成员。
- 不能写死 32 位或 64 位掩码。
- 标记占用和释放不能改变真实大小。
- 查询大小不能改变原来的占用状态。

## 作业批改

你这次四个函数写对了两个。

| 函数          | 结果   | 问题                         |
| ------------- | ------ | ---------------------------- |
| `is_used()`   | ✅ 正确 | 建议显式比较                 |
| `mark_used()` | ✅ 正确 | 无                           |
| `mark_free()` | ❌ 错误 | 把需要保留和清除的位弄反了   |
| `get_size()`  | ❌ 错误 | 应该使用按位与，而不是按位或 |

另外，宏定义中有一个中文全角括号，实际编译时需要换成英文括号。

下面我们重点分析为什么写错。

### 二、`is_used()` 为什么是正确的？

你的代码：

```
bool is_used(const BlockHeader *block)
{
    return block->size & mask;
}
```

假设：

```
block->size = 0x800000A0;
mask        = 0x80000000;
```

那么：

```
  10000000 00000000 00000000 10100000
& 10000000 00000000 00000000 00000000
──────────────────────────────────────
  10000000 00000000 00000000 00000000
```

结果是 `0x80000000`。

虽然结果不是数字 `1`，但是你的函数返回类型是 `bool`，非零值会被转换成 `true`。

所以你的写法正确。

不过工程中更推荐：

```
bool is_used(const BlockHeader *block)
{
    return (block->size & mask) != 0;
}
```

因为这样能更直观地表达你的目的：判断标志位是否被置位。

------

### 三、`mark_used()` 完全正确

```
void mark_used(BlockHeader *block)
{
    block->size |= mask;
}
```

和 STM32 寄存器置位完全一样。

```
GPIOA->ODR |= (1U << 5);
```

按位或的特点是：

- 遇到 `1`，强制置为 `1`。
- 遇到 `0`，保持原值。

因此最高位被置为 1，剩余的大小信息不受影响。

------

### 四、`mark_free()` 为什么错了？

你的代码：

```
void mark_free(BlockHeader *block)
{
    block->size &= mask;
}
```

你想实现的是：

```
把最高位清零，其他位保持不变。
```

但是你实际实现的是：

```
保留最高位，其他位全部清零。
```

正好反了。

我们缩小到 8 位来观察，避免太多数字影响理解。

假设：

```
最高位：表示占用状态
低七位：表示内存大小

当前大小：20
当前状态：已占用
```

那么：

```
原始数据：10010100
掩码数据：10000000
```

执行你的代码：

```
block->size &= mask;
```

得到：

```
  10010100
& 10000000
──────────
  10000000
```

结果变成：

- 占用状态：仍然是 1。
- 内存大小：变成 0。

不仅没有成功释放，还把内存块的大小信息破坏了。

#### 正确写法

```
void mark_free(BlockHeader *block)
{
    block->size &= ~mask;
}
```

先将掩码取反。

```
 mask = 10000000
~mask = 01111111
```

再次计算：

```
  10010100
& 01111111
──────────
  00010100
```

结果：

- 占用状态：0。
- 内存大小：20。

这才是我们想要的结果。

------

### 五、`get_size()` 为什么错了？

你的代码：

```
size_t get_size(const BlockHeader *block)
{
    return block->size | (~mask);
}
```

其实你已经意识到需要将掩码取反了，但是运算符选择错了。

还是以上面的数据为例。

```
  10010100
| 01111111
──────────
  11111111
```

低七位全部变成了 1。

最终返回的是 `255`，而不是我们想要的 `20`。

#### 正确写法

```
size_t get_size(const BlockHeader *block)
{
    return block->size & ~mask;
}
```

计算过程：

```
  10010100
& 01111111
──────────
  00010100
```

结果是 20。

#### 那它和 `mark_free()` 有什么区别？

这是本节最重要的地方之一。

```
block->size &= ~mask;
```

等价于：

```
block->size = block->size & ~mask;
```

它会修改原来的变量。

而：

```
return block->size & ~mask;
```

只是计算并返回结果，并没有修改原来的变量。

| 操作          | 原始值     | 返回的大小 | 操作后的原始值 |
| ------------- | ---------- | ---------- | -------------- |
| `get_size()`  | `10010100` | 20         | `10010100`     |
| `mark_free()` | `10010100` | 无         | `00010100`     |

一个是读取，一个是修改。

这也是为什么 `get_size()` 的参数可以使用 `const`，而 `mark_free()` 不可以。

------

### 六、完整正确源码

```
#include <stddef.h>
#include <stdbool.h>
#include <limits.h>

#define USED_MASK ((size_t)1 << (sizeof(size_t) * CHAR_BIT - 1))

typedef struct BlockHeader
{
    size_t size;
    struct BlockHeader *next;
} BlockHeader;

// 判断是否已经分配
bool is_used(const BlockHeader *block)
{
    return (block->size & USED_MASK) != 0;
}

// 标记为已分配
void mark_used(BlockHeader *block)
{
    block->size |= USED_MASK;
}

// 清除占用标志
void mark_free(BlockHeader *block)
{
    block->size &= ~USED_MASK;
}

// 获取真实大小
size_t get_size(const BlockHeader *block)
{
    return block->size & ~USED_MASK;
}
```

------

### 七、虚拟机实际验证

实际运行结果：

```
used=0x80000000000000a0
wrong_read=0xffffffffffffffff
wrong_free=0x8000000000000000
size=160 used=1
size=160 used=0
4096 OK
```

由于你的虚拟机是 64 位环境，所以最高位在第 63 位。

| 实验                 | 实际结果     |
| -------------------- | ------------ |
| 标记使用             | 正确保留 160 |
| 你的读取方法         | 所有位变成 1 |
| 你的释放方法         | 只剩最高位   |
| 正确读取方法         | 160，已占用  |
| 正确释放方法         | 160，空闲    |
| 连续验证大小 1～4096 | 全部通过     |

这里验证的是位运算逻辑，并不是实际申请了 4096 个内存块。

#### 给你一个以后写位运算的思考方法

不用死记硬背，记住这张表就行。

| 需求                 | 运算         | 原理         |
| -------------------- | ------------ | ------------ |
| 某些位置 1           | `x |= mask`  | 或 1 必为 1  |
| 某些位清零           | `x &= ~mask` | 与 0 必为 0  |
| 某些位翻转           | `x ^= mask`  | 异或 1 取反  |
| 只读取指定的位       | `x & mask`   | 屏蔽其他位   |
| 读取指定位置之外的位 | `x & ~mask`  | 屏蔽指定位置 |

------

## FreeRTOS 为什么只维护空闲链表？

现在我们回到官方源码第 100～104 行。

```
typedef struct A_BLOCK_LINK
{
    struct A_BLOCK_LINK *pxNextFreeBlock;
    size_t xBlockSize;
} BlockLink_t;
```

我们已经解决了 `xBlockSize` 的问题。

接下来重点研究：

```
struct A_BLOCK_LINK *pxNextFreeBlock;
```

注意它的名字不是：

```
pxNextBlock
```

而是：

```
pxNextFreeBlock
```

多了一个 **Free**。

这意味着它指向的是下一个**空闲内存块**，而不是下一个内存块。

#### 8.1 我们之前的设计

假设内存池中存在五块内存：

```
物理内存布局：

┌──────┬──────┬──────┬──────┬──────┐
│  A   │  B   │  C   │  D   │  E   │
│ 空闲 │ 占用 │ 空闲 │ 占用 │ 空闲 │
└──────┴──────┴──────┴──────┴──────┘

我们的链表：

 A ───→ B ───→ C ───→ D ───→ E ───→ NULL
```

之前我们查找空闲块时，需要这样写：

```
while (current != NULL)
{
    if (!current->used && current->size >= request)
    {
        return current;
    }

    current = current->next;
}
```

即使 B 和 D 已经被使用了，我们还是需要遍历它们，然后判断它们是否空闲。

#### 8.2 FreeRTOS 的设计

物理内存布局并没有发生变化。

但是链表的连接方式变了。

```
物理内存布局：

┌──────┬──────┬──────┬──────┬──────┐
│  A   │  B   │  C   │  D   │  E   │
│ 空闲 │ 占用 │ 空闲 │ 占用 │ 空闲 │
└──────┴──────┴──────┴──────┴──────┘

空闲链表：

 A ──────────→ C ──────────→ E ───→ 结束节点
```

B 和 D 已经从空闲链表中摘除了。

但是它们的管理头和数据区仍然真实存在于内存池中。

这样查找空闲块时，在简化模型中就可以写成：

```
while (current != NULL)
{
    if (get_size(current) >= request)
    {
        return current;
    }

    current = current->next;
}
```

不需要再判断 `used`。

因为能够出现在空闲链表中的普通内存块，本身就应该是空闲的。

官方实现还使用了起始和结束哨兵节点，后面再详细讲。

#### 8.3 这种设计有什么好处？

假设存在 1000 个内存块，其中：

- 900 个已经分配。
- 100 个处于空闲状态。

在最坏情况下：

| 设计              | 需要检查的普通内存块数量 |
| ----------------- | ------------------------ |
| 我们之前的全链表  | 1000                     |
| FreeRTOS 空闲链表 | 100                      |

两者仍然都是线性查找，但是后者避免了遍历大量已经分配的内存块。

当然，这种设计也带来了新的问题。

------

### 九、本轮思考：已经不在链表中的内存，如何释放？

假设 B 已经被分配了。

```
┌──────────────┬────────────────────────┐
│ B 的管理头    │ B 的数据区              │
└──────────────┴────────────────────────┘
↑              ↑
0x20000000     0x20000008
```

假设管理头对齐后占 8 字节。

用户申请内存时，得到的是：

```
void *ptr = pvPortMalloc(100);
```

返回地址为：

```
0x20000008
```

此时 B 已经不在空闲链表中了。

过了一段时间，用户调用：

```
vPortFree(ptr);
```

FreeRTOS 现在只拿到了数据区的地址，并没有直接拿到管理头的地址。

**如果你是 FreeRTOS 的开发者，你会如何通过用户传入的 `ptr` 找回 B 的管理头？**

直接补全下面这一行即可。

```
BlockLink_t *block = __________________;
```

已知：

```
size_t xHeapStructSize = 8;
```

这一步正好能用到我们之前在 `split_block()` 中学习过的指针类型转换和按字节偏移。

**完全正确！** 除了中文全角括号需要换成英文半角括号，指针转换的顺序和偏移量都没有问题。

```
BlockLink_t *block =
    (BlockLink_t *)((unsigned char *)ptr - xHeapStructSize);
```

## 对照官方源码：vPortFree()

打开 [heap_4.c 第 354 行 (line 354)](https://github.com/FreeRTOS/FreeRTOS-Kernel/blob/V11.2.0/portable/MemMang/heap_4.c#L354)。

官方源码如下：

```
void vPortFree( void * pv )
{
    uint8_t * puc = ( uint8_t * ) pv;
    BlockLink_t * pxLink;

    if( pv != NULL )
    {
        puc -= xHeapStructSize;

        pxLink = ( void * ) puc;
```

我们将你的代码拆成三行。

```
unsigned char *p = (unsigned char *)ptr;

p -= xHeapStructSize;

BlockLink_t *block = (BlockLink_t *)p;
```

对比一下：

| 步骤           | 你的代码               | FreeRTOS                 |
| -------------- | ---------------------- | ------------------------ |
| 转换为字节指针 | `(unsigned char *)ptr` | `(uint8_t *)pv`          |
| 向前偏移       | `p -= xHeapStructSize` | `puc -= xHeapStructSize` |
| 获得管理头指针 | `(BlockLink_t *)p`     | `pxLink = (void *)puc`   |

核心逻辑完全一致。

#### 1.1 为什么官方最后转换成 `void *`？

```
pxLink = (void *)puc;
```

因为在 C 语言中，`void *` 可以隐式转换为其他对象指针类型。

因此，这里也可以理解为：

```
pxLink = (BlockLink_t *)puc;
```

官方源码注释说明，这里的转换是为了避免编译器产生警告。

注意，这是 C 语言的规则，在 C++ 中不能直接将 `void *` 隐式赋值给其他具体的对象指针类型。

#### 1.2 为什么使用 `xHeapStructSize`，而不是 `sizeof(BlockLink_t)`？

这是一个容易忽略的细节。

看官方源码第 158 行附近：

```
static const size_t xHeapStructSize =
    ( sizeof( BlockLink_t ) +
      ( ( size_t ) ( portBYTE_ALIGNMENT - 1 ) ) )
    & ~( ( size_t ) portBYTE_ALIGNMENT_MASK );
```

它实际上就是我们之前学习的**向上对齐**。

假设：

```
sizeof(BlockLink_t) = 12;
portBYTE_ALIGNMENT = 8;
```

那么：

```
对齐前：12 字节
对齐后：16 字节
```

实际布局：

```
0x20000000
┌───────────────────────────┐
│                           │
│ BlockLink_t               │ 12 字节
│                           │
├───────────────────────────┤
│ 对齐填充                   │ 4 字节
├───────────────────────────┤
│                           │◄── 0x20000010
│ 用户数据区                 │
│                           │
└───────────────────────────┘
```

如果释放时使用：

```
ptr - 12
```

按字节计算，得到的是：

```
0x20000004
```

偏移错误。

而使用：

```
ptr - 16
```

按字节计算，才会得到：

```
0x20000000
```

所以，分配时跳过了多少字节的管理区域，释放时就必须退回多少字节。

**申请和释放必须采用完全一致的内存布局规则。**

------

### 二、找到管理头后，为什么不直接释放？

继续看官方源码第 368～378 行。

```
heapVALIDATE_BLOCK_POINTER( pxLink );

configASSERT(
    heapBLOCK_IS_ALLOCATED( pxLink ) != 0
);

configASSERT(
    pxLink->pxNextFreeBlock ==
    heapPROTECT_BLOCK_POINTER( NULL )
);

if( heapBLOCK_IS_ALLOCATED( pxLink ) != 0 )
{
    if( pxLink->pxNextFreeBlock ==
        heapPROTECT_BLOCK_POINTER( NULL ) )
    {
        heapFREE_BLOCK( pxLink );
```

看起来很复杂，我们先忽略可选的指针保护机制，将其简化成普通 C 代码。

```
if (is_used(block))
{
    if (block->next == NULL)
    {
        mark_free(block);
    }
}
```

FreeRTOS 在释放前主要检查了两个条件。

| 检查条件             | 目的                             |
| -------------------- | -------------------------------- |
| 占用标志是否为 1     | 确认这块内存处于已分配状态       |
| 空闲链表后继是否为空 | 确认管理头符合已分配块的预期状态 |

#### 2.1 为什么要检查占用标志？

假设应用程序出现了下面的错误。

```
unsigned char *image = pvPortMalloc(1024);

vPortFree(image);

vPortFree(image);
```

同一块内存释放了两次。

第一次释放：

```
释放前：used = 1
释放后：used = 0
```

第二次释放时：

```
heapBLOCK_IS_ALLOCATED(pxLink)
```

就有机会发现这块内存已经不是占用状态了。

这就是我们之前讲过的 **Double Free（重复释放）**。

不过要注意，这种检查并不能保证识别所有错误释放行为，尤其是内存已经被重新分配、管理头已经被覆盖或者传入了非法地址的情况。

不能因为底层有检查，应用层就可以随意重复释放。

#### 2.2 为什么要检查 `pxNextFreeBlock`？

回忆上一节的空闲链表。

```
物理内存：

┌──────┬──────┬──────┬──────┬──────┐
│  A   │  B   │  C   │  D   │  E   │
│ 空闲 │ 占用 │ 空闲 │ 占用 │ 空闲 │
└──────┴──────┴──────┴──────┴──────┘

空闲链表：

 A ──────────→ C ──────────→ E ───→ END
```

当 B 被分配出去时，它会被摘出空闲链表，同时将自己的后继指针设置为受保护形式的空指针。

暂时忽略指针保护机制，可以理解为：

```
B->next = NULL;
```

因此，正常情况下：

```
已分配块：
    used = 1
    next = NULL

空闲块：
    used = 0
    next = 下一个空闲块或结束节点
```

这两个检查可以帮助发现部分不符合预期的管理头状态。

------

### 三、释放之后，怎么重新插入空闲链表？

这是 `heap_4` 的核心设计之一。

假设现在内存池的布局如下。

为了便于计算，采用相对于内存池起点的字节偏移，所有大小都包含管理头。

| 内存块 | 起始偏移 | 总大小 | 状态 |
| ------ | -------- | ------ | ---- |
| A      | 0        | 128    | 空闲 |
| B      | 128      | 256    | 占用 |
| C      | 384      | 128    | 空闲 |
| D      | 512      | 256    | 占用 |
| E      | 768      | 256    | 空闲 |

```
0        128              384      512              768          1024
│         │                │        │                │              │
┌─────────┬────────────────┬────────┬────────────────┬──────────────┐
│    A    │       B        │   C    │       D        │      E       │
│  空闲   │      占用      │  空闲  │      占用      │     空闲     │
└─────────┴────────────────┴────────┴────────────────┴──────────────┘
```

当前空闲链表：

```
xStart
   │
   ▼
   A ──────→ C ──────→ E ──────→ pxEnd
```

现在调用：

```
vPortFree(B的数据区地址);
```

我们已经完成了：

```
// 1. 找回管理头
BlockLink_t *B =
    (BlockLink_t *)((unsigned char *)ptr - xHeapStructSize);

// 2. 清除占用标志
mark_free(B);
```

下一步，就是把 B 放回空闲链表。

但是有一个问题。

**为什么不能直接把 B 插入链表头部？**

例如：

```
B->next = head;
head = B;
```

这样不是更快吗？

只需要两条赋值语句，时间复杂度还是 O(1)。

------

### 四、为什么 FreeRTOS 必须按地址顺序维护空闲链表？

假如直接进行头插法。

```
B ───→ A ───→ C ───→ E
```

对应地址：

```
128 ──→ 0 ──→ 384 ──→ 768
```

地址顺序乱了。

这会使我们很难直接利用链表的前后节点寻找物理相邻的内存块。

而 FreeRTOS 采用的是**按照内存地址从小到大排列的空闲链表**。

```
A ───→ B ───→ C ───→ E
```

对应地址：

```
0 ───→ 128 ───→ 384 ───→ 768
```

这样，在找到 B 的插入位置时，就同时找到了两个最值得检查的节点：

```
       待释放
          ↓
 A ─────→ B ─────→ C
 ↑                 ↑
左侧候选块       右侧候选块
```

接下来只需要判断：

- A 和 B 在物理地址上是否连续。
- B 和 C 在物理地址上是否连续。

如果连续，就可以合并。

不需要再从头遍历一次整个链表进行合并。

这正是它与我们之前实现的全链扫描合并设计之间的重要区别。

------

### 五、链表相邻不等于物理地址相邻

这个概念一定要理解，否则后面看合并源码时会很容易混乱。

例如在释放 B 之前：

```
物理布局：

[A 空闲] [B 占用] [C 空闲]

空闲链表：

 A ──────────────→ C
```

虽然：

```
A->next == C
```

但是 A 和 C 之间隔着一个正在使用的 B。

因此不能合并。

如果错误地把它们合并，就可能导致后续申请的内存覆盖 B 正在使用的数据。

#### 如何判断物理地址是否相邻？

假设：

```
A 起始地址 = 0
A 块大小   = 128

B 起始地址 = 128
B 块大小   = 256

C 起始地址 = 384
```

那么：

```
A 起始地址 + A 块大小 = 128 = B 起始地址
```

说明 A 和 B 连续。

同理：

```
B 起始地址 + B 块大小 = 384 = C 起始地址
```

说明 B 和 C 连续。

而：

```
A 起始地址 + A 块大小 = 128 ≠ C 起始地址
```

说明 A 和 C 并不连续。

**判断是否连续，靠的是地址和块大小，而不是链表指针。**

------

### 六、你的下一步实践

这次我们直接实现 FreeRTOS 源码中的物理相邻判断。

假设：

```
typedef struct BlockHeader
{
    size_t size;
    struct BlockHeader *next;
} BlockHeader;
```

注意，这次采用 FreeRTOS 的定义：

- `size` 包含管理头和数据区。
- 两个内存块均已空闲，占用标志已清除。
- 两个指针均有效，属于同一个内存池。
- `left` 的地址小于 `right`。

请补全：

```
bool is_adjacent(const BlockHeader *left,
                 const BlockHeader *right)
{
    return __________________________;
}
```

验收要求：

```
is_adjacent(A, B) → true

is_adjacent(B, C) → true

is_adjacent(A, C) → false
```

不用写完整程序，只需要写这一条 `return` 语句。

你的**数学思路是正确的，但是忽略了 C 语言指针运算的单位。**

你写的是：

```
return right - left == left->size;
```

你想表达的是：

```
右边内存块的起始地址 - 左边内存块的起始地址
                  ==
左边内存块占用的字节数
```

逻辑完全正确。

问题出在 `right - left` 上。

## 两个指针相减，得到的到底是什么？

之前我们学习过指针加法，现在补充一下指针减法。

假设有一个数组：

```
int arr[10];

int *a = &arr[0];
int *b = &arr[3];
```

假设 `int` 占用 4 字节。

```
地址        数组元素

0x1000      arr[0]    ← a
0x1004      arr[1]
0x1008      arr[2]
0x100C      arr[3]    ← b
0x1010      arr[4]
```

此时执行：

```
printf("%td\n", b - a);
```

结果是：

```
3
```

而不是：

```
12
```

为什么？

因为指针相减得到的是两个指针之间相隔的**元素个数**，而不是直接得到字节数。

对于同一个数组中的两个元素指针，可以这样理解：

```
指针差值 = 字节距离 / sizeof(指针所指向的类型)
```

所以：

```
12 / 4 = 3
```

这里还有一个 C 语言规则：指针相减要求两个指针指向同一数组内的元素或其尾后位置。我们的两个独立管理头并不是一个连续的 `BlockHeader` 数组，因此也不能直接对它们进行结构体指针减法。

------

### 二、回到你的代码

假设：

```
typedef struct BlockHeader
{
    size_t size;
    struct BlockHeader *next;
} BlockHeader;
```

在你的 Ubuntu 64 位虚拟机环境中，通常：

```
sizeof(BlockHeader) == 16
```

假设有下面的内存布局：

```
0x1000
┌─────────────────────────┐
│ A 管理头      16 字节    │ ← left
├─────────────────────────┤
│                         │
│ A 数据区     112 字节    │
│                         │
├─────────────────────────┤ 0x1080
│ B 管理头      16 字节    │ ← right
├─────────────────────────┤
│                         │
│ B 数据区                 │
│                         │
└─────────────────────────┘
```

其中：

```
left->size = 128;
```

地址之间相差：

```
0x1080 - 0x1000 = 128 字节
```

而你的指针类型是：

```
BlockHeader *left;
BlockHeader *right;
```

所以不能直接将结构体指针差当作 128 字节使用。即使仅按常见机器上的指针运算方式推算，也会得到 `128 / 16 = 8`，而不是 128，并且这里直接相减不受 C 语言标准保证。

**因此，进行内存池地址计算时，一定要先明确运算单位。**

### 2.1 按照你的思路修改

在底层是同一个连续字节数组的教学内存池中，可以写成：

```
return (const unsigned char *)right
     - (const unsigned char *)left
     == left->size;
```

这样就使用字节作为偏移单位了。

不过，我更推荐你使用下面的写法，也是 FreeRTOS 使用的思路。

### 2.2 官方推荐思路

```
bool is_adjacent(const BlockHeader *left,
                 const BlockHeader *right)
{
    return (const unsigned char *)left + left->size
        == (const unsigned char *)right;
}
```

它的含义是：

```
左块起始地址 + 左块总大小 == 右块起始地址
```

代入数据：

```
0x1000 + 128 == 0x1080

0x1080 == 0x1080

true
```

这种写法还有一个优点：不需要进行有符号指针差值和无符号 `size_t` 之间的比较。

------

### 三、看看 FreeRTOS 官方是怎么写的

打开 [heap_4.c 第 523 行 (line 523)](https://github.com/FreeRTOS/FreeRTOS-Kernel/blob/V11.2.0/portable/MemMang/heap_4.c#L523)。

```
puc = ( uint8_t * ) pxIterator;

if( ( puc + pxIterator->xBlockSize )
    == ( uint8_t * ) pxBlockToInsert )
{
    pxIterator->xBlockSize += pxBlockToInsert->xBlockSize;

    pxBlockToInsert = pxIterator;
}
```

先认识一下这里的变量。

| 官方变量          | 对应我们的变量     | 含义                           |
| ----------------- | ------------------ | ------------------------------ |
| `pxIterator`      | `left`             | 找到的左侧空闲块               |
| `pxBlockToInsert` | `current`          | 正准备释放并插入的内存块       |
| `puc`             | `unsigned char *p` | 用来进行字节地址计算的临时指针 |
| `xBlockSize`      | `size`             | 包含管理头的整个块大小         |

翻译成我们熟悉的写法：

```
unsigned char *p = (unsigned char *)left;

if (p + left->size == (unsigned char *)current)
{
    left->size += current->size;

    current = left;
}
```

第一行判断条件就是我们刚才实现的 `is_adjacent()`。

现在重点来了。

```
left->size += current->size;

current = left;
```

为什么只需要这两行就可以完成左合并？

为什么不需要释放原来的管理头？

为什么还要让 `current` 重新指向 `left`？

这就是我们接下来要理解的内容。

------

## FreeRTOS 如何实现左合并？

继续沿用之前的例子。

| 内存块 | 起始偏移 | 总大小 | 状态     |
| ------ | -------- | ------ | -------- |
| A      | 0        | 128    | 空闲     |
| B      | 128      | 256    | 正在归还 |
| C      | 384      | 128    | 空闲     |
| D      | 512      | 256    | 占用     |
| E      | 768      | 256    | 空闲     |

现在 B 正准备归还到空闲链表。

```
left = A;
current = B;
```

此时 B 的占用标志已经清除，但是还没有正式插入空闲链表。

```
物理内存：

0             128                    384           512
│              │                      │             │
┌──────────────┬──────────────────────┬─────────────┐
│      A       │          B           │      C      │
│     128      │         256          │     128     │
└──────────────┴──────────────────────┴─────────────┘
↑              ↑
left           current

空闲链表：

A ───────────────────────────────────→ C ───→ E
```

#### 4.1 判断能否合并

```
if (is_adjacent(left, current))
```

计算：

```
0 + 128 == 128
```

成立，可以合并。

#### 4.2 扩大左侧内存块的容量

```
left->size += current->size;
```

也就是：

```
A->size = 128 + 256;
```

得到：

```
A->size = 384;
```

现在：

```
0                                    384           512
│                                     │             │
┌─────────────────────────────────────┬─────────────┐
│                                     │             │
│              A                      │      C      │
│             384                     │     128     │
│                                     │             │
└─────────────────────────────────────┴─────────────┘
```

#### 4.3 原来的 B 管理头去哪里了？

实际上它还在那里。

```
0
┌───────────────────────────────┐
│ A 管理头                       │
│ size = 384                    │
├───────────────────────────────┤
│ 原 A 数据区                    │
├───────────────────────────────┤
│ 原 B 管理头                    │ ← 不再作为有效管理头使用
├───────────────────────────────┤
│ 原 B 数据区                    │
└───────────────────────────────┘
384
```

原 B 管理头占用的空间已经成为合并后 A 的可用数据区的一部分。

以后重新分配这段内存时，原 B 管理头中的内容完全可以被用户数据覆盖。

这里不需要调用：

```
free(B);
```

也不需要：

```
memset(B, 0, sizeof(BlockHeader));
```

因为这些管理头本身就是从同一个内存池中划分出来的。

**内存块合并并没有搬运任何数据，只是修改了管理信息，重新定义了这段内存的边界。**

这就是内存管理器设计中非常重要的一个思想。

#### 4.4 为什么不需要加上 `sizeof(BlockHeader)`？

回忆我们自己的分配器，合并时曾经使用：

```
current->size += sizeof(BlockHeader) + next->size;
```

而 FreeRTOS 使用：

```
left->size += current->size;
```

为什么？

因为二者对 `size` 的定义不同。

```
我们的设计：

[管理头][数据区] [管理头][数据区]
        ↑size1          ↑size2

合并后：
size = size1 + 管理头大小 + size2
FreeRTOS：

[管理头 + 数据区] [管理头 + 数据区]
└────size1─────┘ └────size2─────┘

合并后：
size = size1 + size2
```

这也体现了为什么阅读别人源码时，首先要搞清楚每个变量的实际含义，而不是仅仅看变量名。

------

### 五、为什么还要执行 `current = left`？

官方源码：

```
pxBlockToInsert = pxIterator;
```

对应我们的代码：

```
current = left;
```

原因是：**左合并完成后，还要继续尝试右合并。**

左合并之前：

```
[A 128] [B 256] [C 128]
 ↑       ↑
 left    current
```

左合并完成之后：

```
[      A 384      ] [C 128]
 ↑
 left
 current
```

B 已经不是一个独立的有效内存块了。

下一次判断物理连续性，应该使用合并后的 A，而不是已经被吞并的 B。

于是：

```
current = left;
```

接下来就可以继续判断：

```
if (is_adjacent(current, right))
```

计算：

```
0 + 384 == 384
```

成立。

因此还可以继续将 C 合并进来。

最终：

```
[A 128] [B 256] [C 128]

           ↓ 左合并

[      A 384      ] [C 128]

           ↓ 右合并

[            A 512          ]
```

整个过程中没有复制任何用户数据。

------

## 独立实践：实现右合并

现在你已经知道左合并的逻辑了。

我们暂时不考虑哨兵节点、指针保护和边界检查，只关注核心算法。

假设左合并已经完成。

当前空闲链表为：

```
 A ─────────→ C ─────────→ E ───→ NULL
 ↑            ↑
current      right
```

其中：

```
current->size = 384;
right->size = 128;

current->next = right;
right->next = E;
```

我们希望合并完成后：

```
 A ──────────────────────→ E ───→ NULL

 A->size = 512
```

请你补全下面的代码：

```
if (is_adjacent(current, right))
{
    // 1. 扩大当前内存块的容量


    // 2. 跳过被合并的右侧管理头，重新连接链表

}
```

只需要写两行。

这一次的重点不是指针偏移，而是**如何在不丢失后续空闲内存块的情况下，完成链表节点合并。**

**完全正确，而且和 FreeRTOS 官方源码的核心逻辑一致。**

```
current->size += right->size;
current->next = right->next;
```

### 一、对照官方源码

打开 [heap_4.c 第 543～544 行 (line 543)](https://github.com/FreeRTOS/FreeRTOS-Kernel/blob/V11.2.0/portable/MemMang/heap_4.c#L543-L544)。

```
pxBlockToInsert->xBlockSize +=
    heapPROTECT_BLOCK_POINTER(
        pxIterator->pxNextFreeBlock
    )->xBlockSize;

pxBlockToInsert->pxNextFreeBlock =
    heapPROTECT_BLOCK_POINTER(
        pxIterator->pxNextFreeBlock
    )->pxNextFreeBlock;
```

看起来非常复杂，但暂时去掉指针保护机制，再替换变量名：

```
BlockHeader *right = left->next;

current->size += right->size;
current->next = right->next;
```

就是你写的代码。

现在你应该能体会到，很多开源项目的源码看起来很复杂，并不一定是核心算法有多难，而是它还需要考虑：

- 可移植性。
- 边界条件。
- 异常处理。
- 内存保护。
- 不同编译配置。
- 代码规范。

阅读源码时，可以先提取核心算法，再逐步补充这些工程细节。

------

### 二、我们还有最后一个问题没有解决

重新观察合并之前的状态。

```
物理内存：

[A 空闲] [B 归还] [C 空闲] [D 占用] [E 空闲]

空闲链表：

 A ─────────────→ C ─────────────→ E
```

定义三个指针：

```
BlockHeader *left = A;
BlockHeader *current = B;
BlockHeader *right = C;
```

#### 第一步：左合并

```
if (is_adjacent(left, current))
{
    left->size += current->size;
    current = left;
}
```

执行之后：

```
[      A 384      ] [C 128] [D 256] [E 256]
 ↑                   ↑
 left                right
 current
```

此时：

```
left == current
```

两个指针指向同一个管理头。

#### 第二步：右合并

也就是你刚刚写的代码。

```
if (is_adjacent(current, right))
{
    current->size += right->size;
    current->next = right->next;
}
```

执行之后：

```
物理内存：

[          A 512          ] [D 256] [E 256]

空闲链表：

 A ───────────────────────────────→ E
 ↑
 left
 current
```

看起来已经完成了。

但是别忘了，我们最初的任务是**将一个刚刚释放的内存块插入空闲链表**。

正常的单链表插入操作，应该有这样两行：

```
current->next = left->next;
left->next = current;
```

那么，现在还需要执行下面这一行吗？

```
left->next = current;
```

我们来实际推演一下。

------

## 一个非常隐蔽的 Bug：链表自环

由于左合并之后已经执行过：

```
current = left;
```

因此：

```
left->next = current;
```

实际上等价于：

```
left->next = left;
```

也就是：

```
A->next = A;
```

链表从原来的：

```
 A ─────────────→ E ─────→ END
```

变成了：

```
 ┌─────────┐
 │         │
 ▼         │
 A ────────┘

 E ─────────────→ END
```

A 指向了自己，E 则从这条可达链表中丢失了。

这种情况叫作 **链表自环（Self-loop）**。

#### 会造成什么后果？

还记得我们之前写的 First Fit 吗？

```
while (current != NULL)
{
    if (current->size >= request)
    {
        return current;
    }

    current = current->next;
}
```

假设：

```
A->size = 512;

request = 600;
```

第一次循环：

```
512 >= 600   // false

current = A->next;  // A
```

第二次循环：

```
512 >= 600   // false

current = A->next;  // A
```

第三次循环：

```
512 >= 600   // false

current = A->next;  // A
```

永远都走不出去。

如果应用程序调用内存分配函数时遇到这种情况，就可能表现为程序卡死。

而且它不一定每次都发生。如果当前申请的大小只有 100 字节，查找过程甚至可能暂时成功，使这个 Bug 更难定位。

------

### 四、FreeRTOS 如何解决这个问题？

看官方源码第 560 行附近。

```
if( pxIterator != pxBlockToInsert )
{
    pxIterator->pxNextFreeBlock =
        heapPROTECT_BLOCK_POINTER( pxBlockToInsert );
}
```

简化后：

```
if (left != current)
{
    left->next = current;
}
```

就这么简单。

但是这一行判断非常关键。

| 情况           | `left == current` | 是否需要重新连接 |
| -------------- | ----------------- | ---------------- |
| 发生左合并     | 是                | 不需要           |
| 没有发生左合并 | 否                | 需要             |
| 只发生右合并   | 否                | 需要             |
| 左右同时合并   | 是                | 不需要           |

原因是：

- 如果发生了左合并，左侧节点本身就已经在空闲链表中了。
- 如果没有发生左合并，归还的内存块仍然是一个独立节点，需要将它插入链表。

**这就是为什么 FreeRTOS 在最后必须判断两个指针是否相等。**

------

## 把整个插入与合并过程串起来

现在我们可以将这几节学过的内容组合成一个完整的简化函数。

这里采用以下规则：

- 空闲链表按地址升序排列。
- `size` 包含管理头。
- 进入函数前已经清除占用标志。
- 使用一个虚拟头节点 `head`，不参与合并。
- 用 `NULL` 代表链表结束，暂时替代官方的 `pxEnd`。
- 所有普通块都属于同一个连续内存池。
- 不考虑多线程并发和非法输入。

```
bool is_adjacent(const BlockHeader *left,
                 const BlockHeader *right)
{
    return (const unsigned char *)left + left->size
        == (const unsigned char *)right;
}

void insert_free_block(BlockHeader *head,
                       BlockHeader *current)
{
    BlockHeader *left = head;

    // 1. 按照地址从小到大，寻找插入位置
    while (left->next != NULL &&
           (unsigned char *)left->next <
           (unsigned char *)current)
    {
        left = left->next;
    }

    // 2. 保存右侧空闲块
    BlockHeader *right = left->next;

    // 3. 尝试左合并
    if (left != head && is_adjacent(left, current))
    {
        left->size += current->size;
        current = left;
    }

    // 4. 尝试右合并
    if (right != NULL && is_adjacent(current, right))
    {
        current->size += right->size;
        current->next = right->next;
    }
    else
    {
        current->next = right;
    }

    // 5. 没有发生左合并时，插入新节点
    if (left != current)
    {
        left->next = current;
    }
}
```

这就是 FreeRTOS `prvInsertBlockIntoFreeList()` 的核心算法。它是教学简化版，并非官方源码的逐行复制。

------

### 六、四种情况必须全部考虑

一个真正可靠的内存块合并函数，不能只测试左右同时合并的情况。

#### 情况一：左右都不能合并

```
归还前：

[A 空闲] [B 占用] [C 归还] [D 占用] [E 空闲]

归还后：

[A 空闲] [B 占用] [C 空闲] [D 占用] [E 空闲]

空闲链表：

A ───→ C ───→ E
```

只需要插入节点。

#### 情况二：只能左合并

```
归还前：

[A 空闲] [B 归还] [C 占用] [D 空闲]

归还后：

[    A+B 空闲    ] [C 占用] [D 空闲]

空闲链表：

A ───→ D
```

不需要重新插入节点。

#### 情况三：只能右合并

```
归还前：

[A 占用] [B 归还] [C 空闲] [D 占用]

归还后：

[A 占用] [    B+C 空闲    ] [D 占用]

空闲链表：

head ───→ B ───→ NULL
```

B 吞并 C，并替代 C 原来的链表位置。

#### 情况四：左右同时合并

```
归还前：

[A 空闲] [B 归还] [C 空闲] [D 占用] [E 空闲]

归还后：

[       A+B+C 空闲       ] [D 占用] [E 空闲]

空闲链表：

A ───→ E
```

这就是我们刚才分析的情况。

------

### 七、小结：为什么 heap_4 能够减少内存碎片？

假设你管理着一排停车位。

```
[空闲] [使用] [空闲]
```

现在中间的汽车开走了。

```
[空闲] [空闲] [空闲]
```

如果每个停车位仍然独立管理，那么一辆需要两个停车位的大车可能依然无法停入。

而 `heap_4` 会在归还时检查左右两侧：

```
[        一整块连续的空闲区域        ]
```

它没有移动其他车辆，只是重新划分了空闲区域。

这就是空闲块合并的本质。

同时也要注意，**heap_4 能够缓解外部碎片，但不能彻底消除外部碎片。** 如果两个空闲块之间始终夹着一块正在使用的内存，它们依然不能合并。

## 综合验证

### 一、实验目的

之前我们学习了很多零散的知识点：

- 内存块管理头。
- 内存地址偏移。
- 空闲链表。
- 左合并、右合并。
- 链表自环。

现在我们不再单独研究某一行代码，而是站在工程师的角度，思考一个问题：

**我写完了一个内存管理函数，如何证明它是正确的？**

不能只是成功运行一次，没有报错，就认为代码正确。

我们需要主动构造各种不同的输入条件，检查结果是否符合预期。

------

### 二、打开实验源码

**操作位置：Ubuntu 虚拟机，不是开发板。**

目录中有以下文件：

```
heap4-four/
├── merge.c          # 正确版本源码
├── merge            # 正确版本可执行程序
├── no-guard.c       # 故意删除防自环判断的源码
└── no-guard         # 错误版本可执行程序
```

------

### 三、实验是如何设计的？

我申请了一个 1024 字节的连续内存池，将它划分为五个内存块。

```
偏移地址
0          128                384       512                768             1024
│           │                  │         │                  │                │
┌───────────┬──────────────────┬─────────┬──────────────────┬────────────────┐
│     A     │        B         │    C    │        D         │       E        │
│    128    │       256        │   128   │       256        │      256       │
└───────────┴──────────────────┴─────────┴──────────────────┴────────────────┘
```

| 内存块 | 起始偏移 | 总容量 | 实验用途                   |
| ------ | -------- | ------ | -------------------------- |
| A      | 0        | 128 B  | 测试左合并                 |
| B      | 128      | 256 B  | 本次要释放的内存块         |
| C      | 384      | 128 B  | 测试右合并                 |
| D      | 512      | 256 B  | 始终占用，阻止继续合并     |
| E      | 768      | 256 B  | 始终空闲，验证后继是否丢失 |

为什么要特意设计 D 和 E？

假如只使用 A、B、C 三个内存块，即使你错误地写成：

```
current->next = NULL;
```

也有可能通过测试。

因为 C 本来就是最后一个节点，没有后继。

但是增加了 D 和 E 之后，正确的合并算法必须保留 E。

这样就可以检测出链表断裂的问题。

**设计测试用例时，不仅要考虑正确的代码能否通过，还要考虑错误的代码能否被发现。**

------

## 四种情况实际运行结果

为了方便观察，我使用了相对于内存池起点的偏移地址，而不是每次运行都可能变化的虚拟地址。

输出格式为：

```
起始偏移:内存块大小 -> 下一个内存块
```

例如：

```
0:384 -> 768:256 -> NULL
```

表示存在两个空闲块：

- 第一块起始偏移为 0，大小为 384 字节。
- 第二块起始偏移为 768，大小为 256 字节。
- 链表正常结束。

### 4.1 情况一：左右都不能合并

初始状态：

```
[A 占用] [B 归还] [C 占用] [D 占用] [E 空闲]
```

实际输出：

```
none before: 768:256 -> NULL
none after:  128:256 -> 768:256 -> NULL
```

释放前：

```
head ───→ E ───→ NULL
```

释放后：

```
head ───→ B ───→ E ───→ NULL
```

B 的左右都是正在使用的内存，因此不能合并，只能插入链表。

验证结果：

- B 大小保持 256。
- B 正确插入 E 前面。
- E 没有丢失。

**✅ 通过。**

------

### 4.2 情况二：只能左合并

初始状态：

```
[A 空闲] [B 归还] [C 占用] [D 占用] [E 空闲]
```

实际输出：

```
left before: 0:128 -> 768:256 -> NULL
left after:  0:384 -> 768:256 -> NULL
```

参与合并的代码：

```
left->size += current->size;
current = left;
```

计算过程：

```
128 + 256 = 384
```

释放前：

```
[A 128] [B 256] [C 占用] [D 占用] [E 256]
```

释放后：

```
[    A 384    ] [C 占用] [D 占用] [E 256]
```

最终保留的是 A 的管理头，起始偏移仍然是 0。

**✅ 通过。**

------

### 4.3 情况三：只能右合并

初始状态：

```
[A 占用] [B 归还] [C 空闲] [D 占用] [E 空闲]
```

实际输出：

```
right before: 384:128 -> 768:256 -> NULL
right after:  128:384 -> 768:256 -> NULL
```

这里执行的就是你上一轮独立写出来的代码。

```
current->size += right->size;
current->next = right->next;
```

计算：

```
256 + 128 = 384
```

释放前：

```
[A 占用] [B 256] [C 128] [D 占用] [E 256]
```

释放后：

```
[A 占用] [    B 384    ] [D 占用] [E 256]
```

最终保留的是 B 的管理头，起始偏移为 128。

**✅ 通过。**

注意，左合并和右合并虽然最终容量都是 384 字节，但是内存块的起始地址是不同的。

| 合并方式 | 最终起始偏移 | 最终容量 | 保留的管理头 |
| -------- | ------------ | -------- | ------------ |
| 左合并   | 0            | 384      | A            |
| 右合并   | 128          | 384      | B            |

所以，仅仅检查容量是不够的。

------

### 4.4 情况四：左右同时合并

初始状态：

```
[A 空闲] [B 归还] [C 空闲] [D 占用] [E 空闲]
```

实际输出：

```
both before: 0:128 -> 384:128 -> 768:256 -> NULL
both after:  0:512 -> 768:256 -> NULL
```

合并过程：

```
[A 128] [B 256] [C 128] [D 256] [E 256]

              ↓ 左合并

[    A 384    ] [C 128] [D 256] [E 256]

              ↓ 右合并

[          A 512      ] [D 256] [E 256]
```

计算：

```
128 + 256 + 128 = 512
```

D 仍然处于占用状态，因此不能再继续合并。

E 仍然能够通过 A 的后继指针访问。

**✅ 通过。**

------

### 五、最终测试结果

虚拟机完整运行输出：

```
none before: 768:256 -> NULL
none after:  128:256 -> 768:256 -> NULL

left before: 0:128 -> 768:256 -> NULL
left after:  0:384 -> 768:256 -> NULL

right before: 384:128 -> 768:256 -> NULL
right after:  128:384 -> 768:256 -> NULL

both before: 0:128 -> 384:128 -> 768:256 -> NULL
both after:  0:512 -> 768:256 -> NULL

4/4 OK
```

| 验收项目                        | 结果         |
| ------------------------------- | ------------ |
| 无合并插入                      | ✅            |
| 仅左合并                        | ✅            |
| 仅右合并                        | ✅            |
| 双向合并                        | ✅            |
| 管理头位置检查                  | ✅            |
| 内存容量检查                    | ✅            |
| 后继节点保留检查                | ✅            |
| 链表正常结束                    | ✅            |
| AddressSanitizer 检查           | ✅ 未报告错误 |
| UndefinedBehaviorSanitizer 检查 | ✅ 未报告错误 |

这是 Ubuntu 虚拟机上的教学模型验证，并非实际运行 FreeRTOS 内核，也不能证明所有可能的输入情况都不存在问题。

------

## 故意制造一次 Bug

这一部分比正常运行更加值得学习。

我复制了一份源码，只删除了下面这一行判断：

```
if (left != current)
```

原来的代码：

```
if (left != current)
{
    left->next = current;
}
```

修改为：

```
left->next = current;
```

其他核心算法保持不变。

实际运行结果：

```
none before: 768:256 -> NULL
none after:  128:256 -> 768:256 -> NULL

left before: 0:128 -> 768:256 -> NULL
left after:  0:384 ->

Assertion `b != b->next' failed.

exit=134
```

发现没有？

第一组测试居然成功了。

第二组测试才出现问题。

这就是为什么有些程序刚开始运行没有任何异常，但是运行了一段时间之后，突然卡死。

因为之前的操作还没有触发错误代码所需要的特定条件。

#### 6.1 为什么容量还是正确的？

观察这一行：

```
left after: 0:384 ->
```

说明：

```
left->size += current->size;
```

执行正确。

但是后续执行：

```
current = left;

left->next = current;
```

就变成了：

```
left->next = left;
```

形成自环。

```
正确：

A ─────────→ E ─────────→ NULL

错误：

┌────────┐
│        │
▼        │
A ───────┘

E ─────────→ NULL
```

容量正确，链表结构错误。

这两件事情是可以同时发生的。

------

## 认识一个非常实用的 C 语言工具：assert

你在源码中会看到：

```
assert(b != b->next);
```

这就是为什么实验程序没有陷入死循环，而是直接报告了错误。

### 7.1 什么是 assert？

`assert` 中文叫作**断言**。

需要包含头文件：

```
#include <assert.h>
```

你可以把它理解为程序员对程序提出的一个要求：

> 程序运行到这里时，我认为某个条件必须成立。如果不成立，就说明程序内部出现了问题。

例如：

```
assert(b != b->next);
```

含义就是：

> 我认为当前节点绝对不应该指向自己。

如果条件成立，就继续执行。

如果条件不成立，就报告断言失败并中止程序。

可以粗略理解为：

```
if (!(b != b->next))
{
    fprintf(stderr, "Assertion failed\n");
    abort();
}
```

这只是帮助理解的简化写法，标准库的实际实现还会提供文件名、行号等信息。

### 7.2 FreeRTOS 里面你其实已经见过了

回顾我们刚才阅读的源码。

```
configASSERT(
    heapBLOCK_IS_ALLOCATED(pxLink) != 0
);
```

还有：

```
configASSERT(
    pxLink->pxNextFreeBlock ==
    heapPROTECT_BLOCK_POINTER(NULL)
);
```

它们的设计思想与标准 C 的 `assert()` 相同。

只不过 FreeRTOS 使用的是可配置的 `configASSERT()`，具体断言失败后如何处理，由工程配置决定。

在 STM32 上，你可能见过类似这样的写法：

```
#define configASSERT(x)        \
    if ((x) == 0)              \
    {                         \
        taskDISABLE_INTERRUPTS(); \
        for (;;);             \
    }
```

条件不成立，就关闭相关中断并停在那里，方便使用调试器定位问题。

#### 7.3 assert 和普通 if 有什么区别？

这一点在以后写 EdgeVision Terminal 时非常重要。

假设摄像头打开失败：

```
int fd = open("/dev/video11", O_RDWR);
```

不应该仅仅写：

```
assert(fd >= 0);
```

因为摄像头未连接、设备被占用、权限不足等，都是产品运行过程中可能出现的正常异常情况。

应该进行错误处理：

```
if (fd < 0)
{
    perror("open camera");
    return -1;
}
```

而假设我们设计了一个最多保存 10 帧的队列，在持有正确的锁时，却发现队列中存在 11 帧。

这意味着程序违反了自己的设计约束。

就可以在调试阶段使用：

```
assert(queue_size <= 10);
```

| 场景                     | 推荐处理方式      |
| ------------------------ | ----------------- |
| 摄像头没有连接           | `if` 错误处理     |
| 文件不存在               | `if` 错误处理     |
| 内存申请失败             | `if` 错误处理     |
| 网络连接断开             | `if` 错误处理     |
| 链表节点错误地指向自己   | `assert` 辅助检查 |
| 队列长度超过设计上限     | `assert` 辅助检查 |
| 内部状态违反程序设计约束 | `assert` 辅助检查 |

另外，标准 C 的断言可以通过定义 `NDEBUG` 禁用。

所以绝对不要把程序必须执行的业务操作放进断言里。

例如：

```
assert(free_buffer(buffer) == 0);
```

如果断言被禁用，释放函数就可能根本不会执行。

正确思路是先执行操作，再根据实际需要进行错误处理或断言检查。

------

### 八、实验小结

这次实验我们真正学到的，不只是如何合并内存块。

还有一套以后做项目时可以反复使用的验证思路：

```
明确函数应该完成什么
          ↓
构造不同的输入条件
          ↓
确定每种情况的预期结果
          ↓
使用断言自动检查
          ↓
故意制造错误
          ↓
确认测试能够发现错误
```

将来开发摄像头采集、图像帧队列、录像存储、AI 推理模块时，我们也会采用这种方式。

例如，一条最多缓存 5 帧的队列，不能仅仅验证正常情况下能够读写，还要验证：

- 队列已满时怎么办？
- 队列为空时怎么办？
- 生产速度大于消费速度怎么办？
- 消费线程退出时怎么办？
- 摄像头突然断开时怎么办？
- 被丢弃的图像帧是否正确释放？

这些才是项目能够长期稳定运行的关键。

## 完整内存申请与释放流程

前面我们已经拆解了各个核心算法，也完成了四种内存合并情况的验证。现在把所有知识串起来，看看 FreeRTOS 是如何完成一次真正的内存申请与释放的。

### 一、从应用程序出发

假设你现在正在编写一个 STM32 + FreeRTOS 项目，需要临时申请一块内存接收串口数据。

```
void uart_task(void *argument)
{
    uint8_t *buffer = pvPortMalloc(100);

    if (buffer == NULL)
    {
        printf("malloc failed\n");
        vTaskDelete(NULL);
        return;
    }

    // 使用这块内存
    memset(buffer, 0, 100);

    // 使用完毕
    vPortFree(buffer);
    buffer = NULL;

    vTaskDelete(NULL);
}
```

从应用层来看，我们只需要关心两行代码。

```
uint8_t *buffer = pvPortMalloc(100);

vPortFree(buffer);
```

但是在这两行代码背后，FreeRTOS 需要解决很多问题。

- 这 100 字节从哪里来？
- 如何知道哪些内存已经被使用？
- 如何保证返回地址是对齐的？
- 剩余的内存怎么办？
- 为什么释放时不需要告诉它申请了多少字节？
- 如何防止多个任务同时修改内存链表？

我们按照源码执行顺序逐个解决。

------

### 二、准备一个方便理解的内存环境

为了方便计算，后面的所有讲解统一采用下面的假设。

| 参数           | 假设值       |
| -------------- | ------------ |
| 平台           | 32 位 STM32  |
| 内存池起始地址 | `0x20000000` |
| 内存池大小     | 1024 字节    |
| 指针大小       | 4 字节       |
| `size_t` 大小  | 4 字节       |
| 管理头大小     | 8 字节       |
| 内存对齐要求   | 8 字节       |
| 用户申请大小   | 100 字节     |

这些是为了教学推演设置的参数，不是本次 Ubuntu 虚拟机的实测值。

管理头我们已经非常熟悉了。

```
typedef struct A_BLOCK_LINK
{
    struct A_BLOCK_LINK *pxNextFreeBlock;
    size_t xBlockSize;
} BlockLink_t;
┌──────────────────────────┐
│ pxNextFreeBlock   4 字节  │
├──────────────────────────┤
│ xBlockSize        4 字节  │
└──────────────────────────┘
合计：8 字节
```

内存池：

```
static uint8_t ucHeap[1024];
0x20000000
┌──────────────────────────────┐
│                              │
│                              │
│          ucHeap              │
│                              │
│          1024 字节            │
│                              │
│                              │
└──────────────────────────────┘
0x20000400  ← 末尾之后的地址
```

目前它只是一段预留出来的内存空间。

还没有建立空闲链表。

------

## 进入 pvPortMalloc()

打开 [官方源码第 173 行 (line 173)](https://github.com/FreeRTOS/FreeRTOS-Kernel/blob/V11.2.0/portable/MemMang/heap_4.c#L173)。

```
void *pvPortMalloc(size_t xWantedSize)
```

当我们调用：

```
pvPortMalloc(100);
```

就相当于：

```
xWantedSize = 100;
```

先认识一下里面几个重要的变量。

| 变量                             | 含义                                           |
| -------------------------------- | ---------------------------------------------- |
| `xWantedSize`                    | 本次申请需要的空间，后面会加入管理头和对齐开销 |
| `pxBlock`                        | 当前正在检查的内存块                           |
| `pxPreviousBlock`                | 当前内存块的前驱节点                           |
| `pxNewBlockLink`                 | 分割后产生的新管理头                           |
| `pvReturn`                       | 最终返回给用户的地址                           |
| `xFreeBytesRemaining`            | 当前剩余空闲内存总量                           |
| `xMinimumEverFreeBytesRemaining` | 历史最低剩余空闲内存总量                       |
| `xHeapStructSize`                | 对齐后的管理头大小                             |

这些变量不需要背，知道它们分别负责什么即可。

### 3.1 第一步：增加管理头大小

源码第 188 行：

```
xWantedSize += xHeapStructSize;
```

代入数据：

```
xWantedSize = 100 + 8;
```

结果：

```
xWantedSize = 108;
```

为什么不能直接申请 100 字节？

因为 FreeRTOS 还需要在用户数据区前面存放自己的管理信息。

```
┌────────────────────────────┐
│ 管理头              8 字节  │
├────────────────────────────┤
│                            │
│ 用户数据区         100 字节  │
│                            │
└────────────────────────────┘

总大小：108 字节
```

类似于你去快递站寄送一个物品。

物品本身是你需要的，但快递员还需要一个包装箱和地址标签。

所以实际占用的空间一定要包含管理开销。

#### 为什么源码在加法之前还要判断？

官方写法：

```
if (heapADD_WILL_OVERFLOW(
        xWantedSize,
        xHeapStructSize) == 0)
{
    xWantedSize += xHeapStructSize;
}
```

这是为了防止整数溢出。

回忆我们之前自己写的代码：

```
if (padding > SIZE_MAX - request)
{
    return ALLOC_FAILED;
}
```

本质上是同一个思想。

先确定加法不会溢出，再执行加法。

------

### 3.2 第二步：进行内存对齐

当前：

```
xWantedSize = 108;
```

而我们要求 8 字节对齐。

```
108 ÷ 8 = 13 余 4
```

所以还需要补充 4 字节。

源码第 192～199 行附近，核心逻辑：

```
xAdditionalRequiredSize =
    portBYTE_ALIGNMENT -
    (xWantedSize & portBYTE_ALIGNMENT_MASK);
```

假设：

```
portBYTE_ALIGNMENT = 8;
portBYTE_ALIGNMENT_MASK = 7;
```

那么：

```
108 & 7 = 4;
```

为什么按位与可以求余数？

因为 8 是 2 的整数次幂。

```
108 = 01101100
  7 = 00000111
────────────────
      00000100 = 4
```

在这种情况下：

```
108 % 8
```

与：

```
108 & 7
```

结果一致。

所以：

```
xAdditionalRequiredSize = 8 - 4;
```

得到：

```
xAdditionalRequiredSize = 4;
```

最终：

```
xWantedSize = 108 + 4;
```

结果：

```
xWantedSize = 112;
```

此时实际需求变为：

```
┌────────────────────────────┐
│ 管理头              8 字节  │
├────────────────────────────┤
│                            │
│ 用户申请的数据区    100 字节  │
│                            │
├────────────────────────────┤
│ 对齐填充            4 字节  │
└────────────────────────────┘

总大小：112 字节
```

注意，如果原本已经对齐，FreeRTOS 会跳过补齐操作，不会额外再加 8 字节。

**到目前为止，FreeRTOS 还没有真正分配内存，只是计算出了需要多大的内存块。**

------

## 为什么申请内存需要暂停任务调度？

继续向下阅读，会看到：

```
vTaskSuspendAll();
```

这里涉及你熟悉的 FreeRTOS 多任务调度。

假设现在有两个任务。

```
void TaskA(void *arg)
{
    void *p = pvPortMalloc(100);
}
void TaskB(void *arg)
{
    void *p = pvPortMalloc(200);
}
```

两个任务共用同一个内存池。

假设没有任何保护机制。

```
Task A：找到空闲块 X
Task A：准备修改链表

          ↓ 发生任务切换

Task B：找到空闲块 X
Task B：分配 X
Task B：修改链表
Task B：返回地址

          ↓ 切换回 Task A

Task A：继续操作之前找到的 X
Task A：再次分配 X
```

有可能导致：

- 两个任务使用重叠的内存。
- 链表结构被破坏。
- 内存池统计数据错误。

这种多个执行主体竞争共享数据、结果取决于执行顺序的现象，叫作**竞态条件（Race Condition）**。

因此，FreeRTOS 在操作共享的堆管理结构时使用：

```
vTaskSuspendAll();

// 操作内存池和链表

xTaskResumeAll();
```

在传统单核 FreeRTOS 场景中，暂停调度可以避免其他任务在这段操作中切入并修改同一个堆。

需要注意：

**暂停任务调度不等于关闭所有中断。**

也不能因此认为可以在中断服务函数中直接调用 `pvPortMalloc()`。

这个知识点先记住。后面进入 Linux 多线程时，我们还会遇到非常相似的问题，只不过解决方式会涉及互斥锁等同步机制。

------

## 第一次申请内存：初始化内存池

源码中有这样一段：

```
if (pxEnd == NULL)
{
    prvHeapInit();
}
```

为什么要判断 `pxEnd`？

因为 `heap_4` 在首次需要初始化堆时才建立空闲链表。

这叫作**延迟初始化**。

现在跳转到 [prvHeapInit() 第 456 行 (line 456)](https://github.com/FreeRTOS/FreeRTOS-Kernel/blob/V11.2.0/portable/MemMang/heap_4.c#L456)。

### 5.1 首先认识两个特殊节点

```
static BlockLink_t xStart;
static BlockLink_t *pxEnd;
```

这两个节点叫作**哨兵节点（Sentinel Node）**。

你可以把它们理解为一本书的封面和封底。

它们并不是普通的可分配内存块，而是用于标记链表的起点和终点。

```
xStart ───→ 空闲块1 ───→ 空闲块2 ───→ pxEnd
```

其中：

- `xStart` 是独立的静态管理对象。
- `pxEnd` 指向内存池尾部预留的管理头。

### 5.2 确定内存池的起始地址

核心逻辑：

```
uxStartAddress = (portPOINTER_SIZE_TYPE)ucHeap;
```

如果起始地址未对齐，还需要将它向上调整到满足对齐要求的位置。

本次假设：

```
0x20000000
```

已经满足 8 字节对齐，所以不需要调整。

### 5.3 建立结束节点

核心逻辑：

```
uxEndAddress = uxStartAddress + xTotalHeapSize;

uxEndAddress -= xHeapStructSize;
```

代入数据：

```
0x20000000 + 1024 = 0x20000400

0x20000400 - 8    = 0x200003F8
```

这里还会进行向下对齐，本例地址已经对齐。

因此：

```
pxEnd = 0x200003F8
```

内存布局变成：

```
0x20000000
┌──────────────────────────────┐
│                              │
│                              │
│       可管理的空闲块           │
│                              │
│          1016 字节            │
│                              │
│                              │
├──────────────────────────────┤ 0x200003F8
│ pxEnd 结束管理头      8 字节   │
└──────────────────────────────┘
0x20000400
```

所以，即使：

```
configTOTAL_HEAP_SIZE = 1024;
```

初始化后的空闲块总长度也只有：

```
1016
```

而且这 1016 字节里面还包含第一个空闲块的管理头，并不是全部可以作为用户数据使用。

### 5.4 建立第一个空闲块

源码核心逻辑：

```
pxFirstFreeBlock->xBlockSize =
    uxEndAddress - (portPOINTER_SIZE_TYPE)pxFirstFreeBlock;
```

得到：

```
pxFirstFreeBlock->xBlockSize = 1016;
```

最终形成：

```
xStart
   │
   ▼
0x20000000
┌──────────────────────────────┐
│ next = pxEnd                 │
│ size = 1016                  │
├──────────────────────────────┤
│                              │
│       空闲数据区域             │
│          1008 字节            │
│                              │
├──────────────────────────────┤
│ pxEnd                        │
│ size = 0                     │
│ next = NULL                  │
└──────────────────────────────┘
```

空闲链表：

```
xStart ───→ [1016] ───→ pxEnd
```

初始化完成。

------

## 寻找合适的内存块

现在回到 `pvPortMalloc()`。

当前状态：

```
需要申请的块大小：112
空闲内存总量：1016
```

首先判断申请大小是否合法。

```
if (heapBLOCK_SIZE_IS_VALID(xWantedSize) != 0)
```

你已经知道，这是检查申请长度是否侵占了最高位的占用标志。

接下来：

```
if ((xWantedSize > 0) &&
    (xWantedSize <= xFreeBytesRemaining))
```

检查申请大小是否大于 0，以及是否超过总空闲容量。

然后开始 First Fit 查找。

去除指针保护机制后的简化代码：

```
pxPreviousBlock = &xStart;

pxBlock = xStart.pxNextFreeBlock;

while ((pxBlock->xBlockSize < xWantedSize) &&
       (pxBlock->pxNextFreeBlock != NULL))
{
    pxPreviousBlock = pxBlock;

    pxBlock = pxBlock->pxNextFreeBlock;
}
```

当前：

```
xStart ─────→ [1016] ─────→ pxEnd
  ↑              ↑
previous        block
```

判断：

```
1016 < 112
```

结果为假。

因此不需要继续向后寻找，第一个块就满足要求。

这里还有一个值得注意的地方。

为什么没有：

```
if (pxBlock->used == 0)
```

因为 FreeRTOS 维护的是空闲链表。

链表中的普通节点本来就是空闲的。

------

## 摘除目标节点并分割内存

现在已经找到了 1016 字节的空闲块，但我们只需要 112 字节。

显然不能直接浪费剩下的 904 字节。

### 7.1 计算返回地址

源码第 261 行，简化后：

```
pvReturn = (uint8_t *)pxBlock + xHeapStructSize;
```

计算：

```
0x20000000 + 8 = 0x20000008
```

因此：

```
管理头地址：0x20000000
返回地址：  0x20000008
```

FreeRTOS 不会直接将管理头地址返回给用户。

否则用户一写入数据，就会破坏内存管理信息。

### 7.2 从空闲链表中摘除当前节点

源码第 266 行：

```
pxPreviousBlock->pxNextFreeBlock =
    pxBlock->pxNextFreeBlock;
```

操作前：

```
xStart ───→ [1016] ───→ pxEnd
```

操作后：

```
xStart ───────────────→ pxEnd

            [1016]
               ↑
             pxBlock
```

只是修改了指针，并没有删除任何实际内存。

### 7.3 判断是否值得分割

源码第 272 行：

```
if ((pxBlock->xBlockSize - xWantedSize)
    > heapMINIMUM_BLOCK_SIZE)
```

再看第 59 行：

```
#define heapMINIMUM_BLOCK_SIZE \
    ((size_t)(xHeapStructSize << 1))
```

左移一位相当于这里的管理头大小乘以 2。

所以：

```
heapMINIMUM_BLOCK_SIZE = 8 * 2;
```

结果：

```
16
```

本次剩余空间：

```
1016 - 112 = 904
```

判断：

```
904 > 16
```

成立，可以分割。

注意，官方这里用的是严格大于 `>`，不是 `>=`。

如果剩余空间刚好是 16 字节，也不会进行分割，而是将整个块分配出去。这属于实现选择，避免产生过小的空闲块。

### 7.4 创建新的空闲管理头

核心逻辑：

```
pxNewBlockLink =
    (BlockLink_t *)((uint8_t *)pxBlock + xWantedSize);
```

计算：

```
0x20000000 + 112 = 0x20000070
```

新的管理头就放在这个位置。

然后：

```
pxNewBlockLink->xBlockSize =
    pxBlock->xBlockSize - xWantedSize;

pxBlock->xBlockSize = xWantedSize;
```

得到：

```
原块大小：112
新块大小：904
```

最后将新空闲块插回链表。

```
xStart ───→ [904] ───→ pxEnd
```

此时内存布局为：

```
0x20000000
┌──────────────────────────────┐
│ 原管理头               8 B    │
├──────────────────────────────┤ 0x20000008 ← 返回给用户
│                              │
│ 用户申请的数据区       100 B   │
│                              │
├──────────────────────────────┤
│ 对齐填充               4 B    │
├──────────────────────────────┤ 0x20000070
│ 新空闲管理头           8 B    │
├──────────────────────────────┤
│                              │
│ 剩余空闲数据区         896 B   │
│                              │
├──────────────────────────────┤ 0x200003F8
│ pxEnd                  8 B   │
└──────────────────────────────┘
```

------

## 标记内存为已分配

源码第 295 行：

```
xFreeBytesRemaining -= pxBlock->xBlockSize;
```

计算：

```
1016 - 112 = 904
```

接着更新历史最低空闲内存记录。

```
if (xFreeBytesRemaining < xMinimumEverFreeBytesRemaining)
{
    xMinimumEverFreeBytesRemaining = xFreeBytesRemaining;
}
```

然后执行我们之前学过的最高位置位操作。

源码第 310 行：

```
heapALLOCATE_BLOCK(pxBlock);
```

也就是：

```
pxBlock->xBlockSize |= 0x80000000U;
```

在本次假设的 32 位环境中：

```
112 = 0x00000070

设置最高位后：

0x80000070
```

然后将已分配块的后继指针设置为受保护形式的空指针。

简化理解：

```
pxBlock->pxNextFreeBlock = NULL;
```

最后：

```
xTaskResumeAll();

return pvReturn;
```

应用程序终于拿到了：

```
uint8_t *buffer = (uint8_t *)0x20000008;
```

到这里，`pvPortMalloc(100)` 的成功路径就完整走通了。

------

## 进入 vPortFree()

现在用户使用完内存，执行：

```
vPortFree(buffer);
```

传入的地址是：

```
0x20000008
```

### 9.1 找回管理头

这是你之前独立完成的部分。

```
uint8_t *puc = (uint8_t *)pv;

puc -= xHeapStructSize;
```

计算：

```
0x20000008 - 8 = 0x20000000
```

然后恢复管理头指针。

```
BlockLink_t *pxLink = (BlockLink_t *)puc;
```

现在就可以读取：

```
pxLink->xBlockSize
```

得到：

```
0x80000070
```

这也回答了最初的问题：

**为什么释放内存时只需要提供地址，不需要提供大小？**

因为申请时，内存管理器已经把大小记录在数据区前面的管理头中了。

### 9.2 检查状态并清除占用标志

确认该块处于已分配状态，且后继指针符合预期后：

```
heapFREE_BLOCK(pxLink);
```

执行：

```
0x80000070
    ↓ 清除最高位
0x00000070
```

恢复真实块大小：

```
112 字节
```

如果启用了 `configHEAP_CLEAR_MEMORY_ON_FREE`，还会清零相应的数据区域。

默认不能把释放内存理解为一定将原有数据清零。

### 9.3 恢复空闲内存统计

```
xFreeBytesRemaining += pxLink->xBlockSize;
```

计算：

```
904 + 112 = 1016
```

### 9.4 插入空闲链表并合并

源码第 395 行：

```
prvInsertBlockIntoFreeList(pxLink);
```

释放前：

```
[已占用 112] [空闲 904] [END]
```

清除标志后：

```
[空闲 112] [空闲 904] [END]
```

检查物理地址：

```
0x20000000 + 112 = 0x20000070
```

与右侧空闲块起始地址相同。

因此发生右合并。

也就是你之前写出来的：

```
current->size += right->size;

current->next = right->next;
```

最终：

```
112 + 904 = 1016
```

空闲链表恢复为：

```
xStart ───→ [1016] ───→ pxEnd
```

内存池回到了初始化后的状态。

这一次申请与释放完成。

------

## 完整生命周期总结

| 阶段         | 操作                | 结果         |
| ------------ | ------------------- | ------------ |
| 用户申请     | `pvPortMalloc(100)` | 100 B        |
| 增加管理头   | 100 + 8             | 108 B        |
| 内存对齐     | 108 + 4             | 112 B        |
| 初始化内存池 | 1024 - 8            | 1016 B       |
| 查找空闲块   | First Fit           | 找到 1016 B  |
| 分割内存     | 1016 - 112          | 剩余 904 B   |
| 标记占用     | 最高位置 1          | `0x80000070` |
| 返回地址     | 管理头地址 + 8      | `0x20000008` |
| 释放内存     | 找回管理头          | `0x20000000` |
| 清除标志     | 最高位清零          | 112 B        |
| 合并空闲块   | 112 + 904           | 1016 B       |

整个过程中还有一个细节。

| 统计变量         | 初始化后 | 申请后 | 释放后 |
| ---------------- | -------- | ------ | ------ |
| 当前空闲内存     | 1016     | 904    | 1016   |
| 历史最低空闲内存 | 1016     | 904    | 904    |

历史最低空闲内存不会因为释放而恢复。

这就是为什么在 FreeRTOS 项目中，可以使用：

```
xPortGetFreeHeapSize();
```

查看当前空闲内存。

使用：

```
xPortGetMinimumEverFreeHeapSize();
```

观察系统运行过程中堆内存最紧张时还剩多少空间。

不过，这些总量不能直接告诉你最大连续空闲块有多大。

------

## 就业面试复盘

#### 面试官：你了解 FreeRTOS 的 heap_4 内存管理机制吗？

现在你可以这样回答：

> heap_4 使用一段预留的内存空间作为堆，通过按地址升序排列的单向空闲链表管理内存。
>
> 每个内存块前面都有一个管理头，记录块大小和下一个空闲块的地址。其中块大小的最高位用于表示当前内存块是否已被分配。
>
> 申请时，先计算管理头和内存对齐产生的额外开销，然后使用 First Fit 算法寻找满足要求的空闲块。如果剩余空间足够，就进行分割，并将剩余部分保留在空闲链表中。
>
> 释放时，通过用户指针向前偏移找回管理头，清除占用标志，再按照地址顺序插入空闲链表，同时检查左右相邻的空闲块并尝试合并。
>
> 这种方式能够缓解外部碎片，但不能完全消除碎片。由于申请和释放都可能需要遍历空闲链表，执行时间也与空闲块数量有关。

这已经不是简单地背诵 heap_4 的特点了，因为你亲手实现过其中多个关键算法，也看过错误代码造成的实际结果。

------

## 回到 EdgeVision Terminal 项目

为什么花这么多时间学习内存？

因为你的项目未来会涉及大量图像缓冲区。

以我们已经预览成功的摄像头为例：

```
3840 × 2160
NV12
```

一帧紧密排列的图像大小约为：

```
3840 × 2160 × 1.5
= 12,441,600 Byte
≈ 11.87 MiB
```

如果每秒处理 25 帧：

```
11.87 × 25 ≈ 296.63 MiB/s
```

如果每帧都重新申请、复制、释放，就会给内存管理和数据搬运带来很大的压力。

我们最终希望实现的是：

```
初始化
   ↓
准备有限数量的图像缓冲区
   ↓
摄像头采集
   ↓
图像处理 / AI 推理 / 显示
   ↓
归还缓冲区
   ↓
重复利用
```

而不是每次都重新创建一份大图像。

正式项目不会使用我们自己编写的 `my_malloc()`，而会根据场景使用 C++ 资源管理、V4L2 和 GStreamer 的缓冲区管理机制。
