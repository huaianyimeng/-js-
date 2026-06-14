import tkinter as tk
from tkinter import ttk, messagebox

class HexDecConverterApp:
    def __init__(self, root):
        self.root = root
        self.root.title("进制转换器")
        self.root.geometry("400x300")

        # 创建笔记本组件用于切换页面
        self.notebook = ttk.Notebook(root)
        
        # 创建两个框架，分别用于十六进制转十进制和十进制转十六进制
        self.hex_to_dec_frame = ttk.Frame(self.notebook)
        self.dec_to_hex_frame = ttk.Frame(self.notebook)

        # 将框架添加到笔记本中
        self.notebook.add(self.hex_to_dec_frame, text='十六进制 -> 十进制')
        self.notebook.add(self.dec_to_hex_frame, text='十进制 -> 十六进制')

        # 布局笔记本
        self.notebook.pack(expand=True, fill='both', padx=10, pady=10)

        # 初始化两个页面
        self.create_hex_to_dec_page()
        self.create_dec_to_hex_page()

    def create_hex_to_dec_page(self):
        """创建十六进制转十进制页面"""
        frame = self.hex_to_dec_frame
        
        # 输入提示标签
        ttk.Label(frame, text="请输入十六进制数 (例如: FF, -A, 0x1B):").grid(column=0, row=0, columnspan=2, sticky=tk.W, padx=10, pady=10)

        # 输入框
        self.hex_input = tk.Entry(frame, width=30)
        self.hex_input.grid(column=0, row=1, columnspan=2, padx=10, pady=5)
        
        # 有符号/无符号选择
        self.signed_var_hex = tk.BooleanVar(value=False) # 默认为无符号
        signed_check_hex = tk.Checkbutton(
            frame, 
            text="按有符号数处理 (补码)", 
            variable=self.signed_var_hex,
            command=self.on_signed_change_hex
        )
        signed_check_hex.grid(column=0, row=2, columnspan=2, sticky=tk.W, padx=10, pady=5)

        # 转换按钮
        convert_btn = tk.Button(
            frame, 
            text="转换为十进制", 
            command=self.convert_hex_to_dec,
            bg="#4CAF50",
            fg="white"
        )
        convert_btn.grid(column=0, row=3, padx=10, pady=15)

        # 清空按钮
        clear_btn = tk.Button(
            frame, 
            text="清空", 
            command=lambda: self.clear_entries(self.hex_input, self.dec_output),
            bg="#f44336",
            fg="white"
        )
        clear_btn.grid(column=1, row=3, padx=10, pady=15)

        # 输出提示标签
        ttk.Label(frame, text="对应的十进制数:").grid(column=0, row=4, columnspan=2, sticky=tk.W, padx=10, pady=(20, 0))

        # 输出框 (只读)
        self.dec_output = tk.Text(frame, height=3, width=30, state='disabled')
        self.dec_output.grid(column=0, row=5, columnspan=2, padx=10, pady=5)

    def create_dec_to_hex_page(self):
        """创建十进制转十六进制页面"""
        frame = self.dec_to_hex_frame

        # 输入提示标签
        ttk.Label(frame, text="请输入十进制数 (例如: 255, -10):").grid(column=0, row=0, columnspan=2, sticky=tk.W, padx=10, pady=10)

        # 输入框
        self.dec_input = tk.Entry(frame, width=30)
        self.dec_input.grid(column=0, row=1, columnspan=2, padx=10, pady=5)

        # 有符号/无符号选择
        self.signed_var_dec = tk.BooleanVar(value=False) # 默认为无符号
        signed_check_dec = tk.Checkbutton(
            frame, 
            text="按有符号数处理 (补码)", 
            variable=self.signed_var_dec,
            command=self.on_signed_change_dec
        )
        signed_check_dec.grid(column=0, row=2, columnspan=2, sticky=tk.W, padx=10, pady=5)

        # 转换按钮
        convert_btn = tk.Button(
            frame, 
            text="转换为十六进制", 
            command=self.convert_dec_to_hex,
            bg="#2196F3",
            fg="white"
        )
        convert_btn.grid(column=0, row=3, padx=10, pady=15)

        # 清空按钮
        clear_btn = tk.Button(
            frame, 
            text="清空", 
            command=lambda: self.clear_entries(self.dec_input, self.hex_output),
            bg="#f44336",
            fg="white"
        )
        clear_btn.grid(column=1, row=3, padx=10, pady=15)

        # 输出提示标签
        ttk.Label(frame, text="对应的十六进制数:").grid(column=0, row=4, columnspan=2, sticky=tk.W, padx=10, pady=(20, 0))

        # 输出框 (只读)
        self.hex_output = tk.Text(frame, height=3, width=30, state='disabled')
        self.hex_output.grid(column=0, row=5, columnspan=2, padx=10, pady=5)

    def on_signed_change_hex(self):
        """当十六进制页面的有符号复选框改变时触发"""
        # 清空输出框，因为规则变了
        self.dec_output.config(state='normal')
        self.dec_output.delete('1.0', tk.END)
        self.dec_output.config(state='disabled')

    def on_signed_change_dec(self):
        """当十进制页面的有符号复选框改变时触发"""
        # 清空输出框，因为规则变了
        self.hex_output.config(state='normal')
        self.hex_output.delete('1.0', tk.END)
        self.hex_output.config(state='disabled')

    def clear_entries(self, input_widget, output_widget):
        """清空输入和输出框"""
        input_widget.delete(0, tk.END)
        output_widget.config(state='normal')
        output_widget.delete('1.0', tk.END)
        output_widget.config(state='disabled')

    def set_text_in_readonly_widget(self, widget, text):
        """向只读文本框中设置文本"""
        widget.config(state='normal')
        widget.delete('1.0', tk.END)
        widget.insert('1.0', text)
        widget.config(state='disabled')

    def convert_hex_to_dec(self):
        """执行十六进制到十进制的转换"""
        hex_str = self.hex_input.get().strip()
        if not hex_str:
            messagebox.showwarning("输入错误", "请先输入一个十六进制数。")
            return

        try:
            # 移除可能的 '0x' 或 '0X' 前缀
            clean_hex_str = hex_str.replace('0x', '').replace('0X', '')
            
            if self.signed_var_hex.get():
                # 有符号处理：假定为16位（可扩展）
                # 先转换为无符号整数
                unsigned_val = int(clean_hex_str, 16)
                bit_width = len(clean_hex_str) * 4 # 每个十六进制位对应4个二进制位
                
                # 计算最大正数值 (例如 16位就是 0x7FFF)
                max_positive = (1 << (bit_width - 1)) - 1
                # 计算最大值 (例如 16位就是 0xFFFF)
                max_value = (1 << bit_width) - 1
                
                # 如果超过最大正数，则认为是负数 (补码)
                if unsigned_val > max_positive:
                    signed_val = unsigned_val - max_value - 1
                else:
                    signed_val = unsigned_val
                result = str(signed_val)
            else:
                # 无符号处理
                result = str(int(clean_hex_str, 16))
                
            self.set_text_in_readonly_widget(self.dec_output, result)

        except ValueError:
            messagebox.showerror("转换错误", f"'{hex_str}' 不是一个有效的十六进制数。")

    def convert_dec_to_hex(self):
        """执行十进制到十六进制的转换"""
        dec_str = self.dec_input.get().strip()
        if not dec_str:
            messagebox.showwarning("输入错误", "请先输入一个十进制数。")
            return

        try:
            dec_val = int(dec_str)
            
            if self.signed_var_dec.get():
                # 有符号处理：假定为16位（可扩展）
                bit_width = 16
                mask = (1 << bit_width) - 1  # 0xFFFF for 16-bit
                
                # 使用掩码确保结果在指定位宽内
                result = format(dec_val & mask, f'0{bit_width//4}X') # //4 因为每4位二进制是1位十六进制
            else:
                # 无符号处理：只允许非负数
                if dec_val < 0:
                     messagebox.showerror("转换错误", "无符号模式下，十进制数不能为负数。")
                     return
                result = format(dec_val, 'X')
                
            self.set_text_in_readonly_widget(self.hex_output, "0x" + result.lower())

        except ValueError:
            messagebox.showerror("转换错误", f"'{dec_str}' 不是一个有效的十进制整数。")

if __name__ == "__main__":
    root = tk.Tk()
    app = HexDecConverterApp(root)
    root.mainloop()