import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "./badge";
import { Button } from "./button";
import { Card, CardContent, CardHeader, CardTitle } from "./card";
import { Checkbox } from "./checkbox";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "./dialog";
import { Input } from "./input";
import { Label } from "./label";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "./sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./table";
import { Textarea } from "./textarea";

export default { title: "UI/Components" } satisfies Meta;
export const ButtonStory: StoryObj = {
  render: () => <Button>依頼を送信</Button>,
};
export const InputStory: StoryObj = {
  render: () => <Input aria-label="検索" placeholder="店舗名を入力" />,
};
export const LabelStory: StoryObj = {
  render: () => <Label htmlFor="story-input">依頼内容</Label>,
};
export const TextareaStory: StoryObj = {
  render: () => <Textarea aria-label="依頼内容" placeholder="依頼内容を入力" />,
};
export const CardStory: StoryObj = {
  render: () => (
    <Card>
      <CardHeader>
        <CardTitle>依頼の概要</CardTitle>
      </CardHeader>
      <CardContent>回答済みの依頼です。</CardContent>
    </Card>
  ),
};
export const BadgeStory: StoryObj = { render: () => <Badge>回答済み</Badge> };
export const CheckboxStory: StoryObj = {
  render: () => <Checkbox aria-label="選択" />,
};
export const TableStory: StoryObj = {
  render: () => (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>店舗名</TableHead>
          <TableHead>月額料金</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell>Store A</TableCell>
          <TableCell>12,800 円</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  ),
};
export const DialogStory: StoryObj = {
  render: () => (
    <Dialog>
      <DialogTrigger asChild>
        <Button>詳細を開く</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>依頼の詳細</DialogTitle>
        <p>依頼内容を確認できます。</p>
      </DialogContent>
    </Dialog>
  ),
};
export const SheetStory: StoryObj = {
  render: () => (
    <Sheet>
      <SheetTrigger asChild>
        <Button>メニューを開く</Button>
      </SheetTrigger>
      <SheetContent>
        <SheetTitle>メニュー</SheetTitle>
        <p>依頼一覧</p>
      </SheetContent>
    </Sheet>
  ),
};
