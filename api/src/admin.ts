import { Controller, Get, Header, Module, UseGuards } from '@nestjs/common';
import { ApiCookieAuth } from '@nestjs/swagger';
import { AuthModule, RequireRoles, RolesGuard, SessionGuard, sessionCookie } from './auth.js';
import { Database, DatabaseModule } from './database.js';

@ApiCookieAuth(sessionCookie)
@Controller('admin')
@UseGuards(SessionGuard, RolesGuard)
@RequireRoles('ADMIN')
class AdminController {
  constructor(private readonly db: Database) {}

  @Get('doctors')
  @Header('Cache-Control', 'no-store')
  async doctors() {
    const { rows } = await this.db.query(
      `SELECT wallet, name, registration_number AS "registrationNumber", status FROM users
       WHERE role = 'DOCTOR' ORDER BY (status = 'PENDING') DESC, created_at DESC, wallet LIMIT 100`,
    );
    return rows;
  }

  @Get('users')
  @Header('Cache-Control', 'no-store')
  async users() {
    const { rows } = await this.db.query(
      'SELECT role, status, count(*)::int AS count FROM users GROUP BY role, status ORDER BY role, status',
    );
    return rows;
  }

  @Get('audit')
  @Header('Cache-Control', 'no-store')
  async audit() {
    const { rows } = await this.db.query(
      `SELECT name AS action, data->>'doctor' AS doctor, tx_hash AS "transactionHash"
       FROM chain_events WHERE name IN ('DoctorApplied', 'DoctorVerified', 'DoctorSuspended')
       ORDER BY block_number DESC, log_index DESC LIMIT 100`,
    );
    return rows;
  }
}

@Module({ imports: [AuthModule, DatabaseModule], controllers: [AdminController] })
export class AdminModule {}
