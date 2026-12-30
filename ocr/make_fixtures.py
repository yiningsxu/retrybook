"""仅用于重新生成合成测试样本。日常识别无需系统字体。"""
from pathlib import Path
from PIL import Image, ImageFont, ImageDraw

target = Path(__file__).parent / "fixtures"
target.mkdir(exist_ok=True)
fonts = Path("/System/Library/Fonts/Supplemental")
cn = ImageFont.truetype(fonts / 'Songti.ttc', 50)
latin = ImageFont.truetype(fonts / 'Times New Roman.ttf', 52)
math = ImageFont.truetype(fonts / 'Times New Roman.ttf', 72)
exp = ImageFont.truetype(fonts / 'Times New Roman.ttf', 44)

def new(width, height):
    page = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(page)
    return page, draw

page, draw = new(1120, 210)
draw.text((48, 24), "已知关于 x 的一元一次方程", "black", font=cn)
draw.text((48, 109), "3x + 5 = 20，求 x 的值。", "black", font=cn)
page.save(target / 'math-cn.png')

page, draw = new(1250, 230)
draw.text((48, 30), "Choose the correct answer.", "black", font=latin)
draw.text((48, 120), "She usually (go / goes) to school by bike.", "black", font=latin)
page.save(target / 'english.png')

page, draw = new(1200, 570)
draw.text((48, 25), "如图，在直角三角形 ABC 中，", "black", font=cn)
draw.text((48, 104), "已知 AC = 3，BC = 4，求斜边 AB 的长。", "black", font=cn)
draw.line([(404, 205), (404, 475), (764, 475), (404, 205)], fill='black', width=4)
draw.line([(404, 450), (429, 450), (429, 475)], fill='black', width=3)
for char, x, y in [('A', 343, 164), ('B', 789, 432), ('C', 342, 450)]:
    draw.text((x,y), char, 'black', font=latin)
page.save(target / 'geometry.png')

page, draw = new(830, 260)
draw.text((48, 22), "解下列一元二次方程：", "black", font=cn)
x = 110
for text, size, lift in [('x', math, 0), ('2', exp, 35), (' + 5x + 6 = 0', math, 0)]:
    draw.text((x, 205 - lift), text, 'black', font=size, anchor="ls")
    x += size.getlength(text)
page.save(target / 'formula.png')
