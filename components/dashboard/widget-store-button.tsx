'use client';

import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { getAvailableWidgets } from '@/lib/widgets/registry';
import { useDashboardStore } from '@/lib/widgets/store';

export function WidgetStoreButton() {
    const [open, setOpen] = useState(false);
    const { addWidget } = useDashboardStore();
    const availableWidgets = getAvailableWidgets();

    const handleAddWidget = (type: Parameters<typeof addWidget>[0]) => {
        addWidget(type);
        setOpen(false);
    };

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger
                render={
                    <Button
                        variant="outline"
                        size="sm"
                        className="bg-background"
                    />
                }
            >
                <Plus className="mr-2 h-4 w-4" />
                Add Widget
            </DialogTrigger>
            <DialogContent className="sm:max-w-[600px]">
                <DialogHeader>
                    <DialogTitle>Widget Store</DialogTitle>
                    <DialogDescription>
                        Add official widgets to your dashboard
                    </DialogDescription>
                </DialogHeader>

                <div className="grid gap-4 py-4">
                    {availableWidgets.map((widget) => {
                        const IconComponent = widget.icon;
                        return (
                            <Card
                                key={widget.type}
                                role="button"
                                className="cursor-pointer transition-colors hover:bg-accent hover:text-accent-foreground"
                                onClick={() => handleAddWidget(widget.type)}
                            >
                                <CardHeader className="pb-3">
                                    <div className="flex items-center gap-3">
                                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
                                            <IconComponent className="h-5 w-5 text-primary" />
                                        </div>
                                        <div className="flex-1">
                                            <CardTitle className="text-base">
                                                {widget.name}
                                            </CardTitle>
                                        </div>
                                        <Button size="sm" variant="outline">
                                            Add
                                        </Button>
                                    </div>
                                </CardHeader>
                                <CardContent className="pb-3">
                                    <p className="text-sm text-muted-foreground">
                                        {widget.description}
                                    </p>
                                </CardContent>
                            </Card>
                        );
                    })}
                </div>
            </DialogContent>
        </Dialog>
    );
}
