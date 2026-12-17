import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  LoginDto,
  LoginInput,
  LoginSchema,
  RegisterOwnerDto,
  RegisterOwnerInput,
  RegisterOwnerSchema,
} from './auth.schemas';
import { AuthService } from './auth.service';

@ApiTags('Auth')
@Controller('api/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @ApiOperation({ summary: 'Register a new business owner account' })
  @ApiBody({ type: RegisterOwnerDto })
  @ApiResponse({ status: 201, description: 'Owner registered successfully' })
  @ApiResponse({ status: 409, description: 'Email is already registered' })
  register(
    @Body(new ZodValidationPipe(RegisterOwnerSchema))
    body: RegisterOwnerInput,
  ) {
    return this.authService.registerOwner(body);
  }

  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Authenticate with email and password' })
  @ApiBody({ type: LoginDto })
  @ApiResponse({ status: 200, description: 'Login successful' })
  @ApiResponse({ status: 401, description: 'Invalid email or password' })
  login(@Body(new ZodValidationPipe(LoginSchema)) body: LoginInput) {
    return this.authService.login(body);
  }
}
