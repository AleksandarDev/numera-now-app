import { ClerkLoaded, ClerkLoading, SignIn } from '@clerk/nextjs';
import { Loader2 } from 'lucide-react';
import Image from 'next/image';

export default function Page() {
    return (
        <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2">
            <div className="h-full lg:flex flex-col items-center justify-center px-4">
                <div className="text-center space-y-4 pt-16">
                    <h1 className="font-bold text-3xl text-foreground">
                        Welcome Back!
                    </h1>
                    <p className="text-base text-muted-foreground">
                        Log in or Create Account to get back into your
                        dashboard!
                    </p>
                    <div className="flex items-center justify-center mt-8">
                        <ClerkLoaded>
                            <SignIn path="/sign-in" />
                        </ClerkLoaded>
                        <ClerkLoading>
                            <Loader2 className="animate-spin text-muted-foreground" />
                        </ClerkLoading>
                    </div>
                </div>
            </div>
            <div className="h-full bg-info hidden lg:flex items-center justify-center">
                <Image src="/wired.svg" height={100} width={100} alt="Logo" />
            </div>
        </div>
    );
}
