import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module';
import { BillingModule } from './billing/billing.module';
import { BrandingModule } from './branding/branding.module';
import { CashModule } from './cash/cash.module';
import { WaitersModule } from './waiters/waiters.module';
import { CustomersModule } from './customers/customers.module';
import { TabsModule } from './tabs/tabs.module';
import { CatalogModule } from './catalog/catalog.module';
import { DatabaseModule } from './db/database.module';
import { HealthController } from './health.controller';
import { CouponsModule } from './coupons/coupons.module';
import { DeliveriesModule } from './deliveries/deliveries.module';
import { CourierAppModule } from './courier-app/courier-app.module';
import { CourierCallsModule } from './courier-calls/courier-calls.module';
import { Base87Module } from './base87/base87.module';
import { QueroModule } from './quero/quero.module';
import { IfoodModule } from './ifood/ifood.module';
import { NinetyNineModule } from './ninety-nine/ninety-nine.module';
import { MenuModule } from './menu/menu.module';
import { OrdersModule } from './orders/orders.module';
import { MailModule } from './mail/mail.service';
import { CitiesModule } from './cities/cities.module';
import { MarketplaceModule } from './marketplace/marketplace.module';
import { PhotosModule } from './photos/photos.module';
import { PlatformModule } from './platform/platform.module';
import { ProspectsModule } from './prospects/prospects.module';
import { ReportsModule } from './reports/reports.module';
import { VisitsModule } from './visits/visits.module';
import { RoutingModule } from './routing/routing.module';
import { TeamModule } from './team/team.module';
import { PushModule } from './push/push.module';
import { StaffPushModule } from './push/staff-push';
import { LoyaltyModule } from './loyalty/loyalty.module';
import { PointsModule } from './points/points.module';
import { StoresModule } from './stores/stores.module';
import { WhatsappModule } from './whatsapp/whatsapp.module';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), DatabaseModule, MailModule, AuthModule, BrandingModule, StoresModule, MenuModule, CatalogModule, OrdersModule, DeliveriesModule, CourierAppModule, CourierCallsModule, QueroModule, IfoodModule,
    NinetyNineModule, Base87Module, ReportsModule, VisitsModule, CashModule, WaitersModule, TabsModule, CustomersModule, PlatformModule, BillingModule, ProspectsModule, CitiesModule, MarketplaceModule, PhotosModule, CouponsModule, RoutingModule, TeamModule, PushModule, StaffPushModule, LoyaltyModule, PointsModule, WhatsappModule],
  controllers: [HealthController],
})
export class AppModule {}
