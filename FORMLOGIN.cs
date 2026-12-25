using System;
using System.Drawing;
using System.Windows.Forms;

public class FORMLOGIN : Form
{
    // Ganti nilai ini jika ingin memakai akun yang berbeda.
    private const string UsernameBenar = "admin";
    private const string PasswordBenar = "12345";

    private const string UsernameKosong = "";
    private const string PasswordKosong = "";

    private readonly TextBox txtUsername;
    private readonly TextBox txtPassword;

    public FORMLOGIN()
    {
        Text = "Form Login";
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(360, 260);
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        BackColor = Color.WhiteSmoke;
        Font = new Font("Segoe UI", 10F);

        var judul = new Label
        {
            Text = "LOGIN",
            Font = new Font("Segoe UI", 20F, FontStyle.Bold),
            ForeColor = Color.FromArgb(35, 75, 125),
            TextAlign = ContentAlignment.MiddleCenter,
            Location = new Point(30, 18),
            Size = new Size(300, 38)
        };

        var labelUsername = new Label
        {
            Text = "Username",
            Location = new Point(38, 75),
            AutoSize = true
        };

        txtUsername = new TextBox
        {
            Location = new Point(38, 98),
            Size = new Size(284, 28),
            Name = "txtUsername"
        };

        var labelPassword = new Label
        {
            Text = "Password",
            Location = new Point(38, 135),
            AutoSize = true
        };

        txtPassword = new TextBox
        {
            Location = new Point(38, 158),
            Size = new Size(284, 28),
            Name = "txtPassword",
            UseSystemPasswordChar = true
        };

        var tombolLogin = new Button
        {
            Text = "Login",
            Location = new Point(38, 202),
            Size = new Size(284, 36),
            BackColor = Color.FromArgb(35, 75, 125),
            ForeColor = Color.White,
            FlatStyle = FlatStyle.Flat,
            Cursor = Cursors.Hand
        };
        tombolLogin.FlatAppearance.BorderSize = 0;
        tombolLogin.Click += TombolLogin_Click;

        AcceptButton = tombolLogin;
        Controls.AddRange(new Control[]
        {
            judul, labelUsername, txtUsername,
            labelPassword, txtPassword, tombolLogin
        });
    }

    private void TombolLogin_Click(object sender, EventArgs e)
    {
        if (txtUsername.Text.Trim() == UsernameKosong || txtPassword.Text == PasswordKosong)
        {
            MessageBox.Show("username dan pasword tidak boleh kosong.", "Login Gagal", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }
        else if (txtUsername.Text.Trim() == UsernameBenar && txtPassword.Text == PasswordBenar)
        {
            MessageBox.Show("Login berhasil.", "Informasi", MessageBoxButtons.OK, MessageBoxIcon.Information);
            Hide();

            var formUtama = new RegisterSurat.MainForm();
            formUtama.FormClosed += (s, args) => Close();
            formUtama.Show();
            return;
        }        
        else if (txtUsername.Text.Trim() != UsernameBenar)
        {
            MessageBox.Show("Username salah.", "Login gagal", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            txtUsername.Clear();
            txtUsername.Focus();
        }
        else
        {
            MessageBox.Show("Password salah.", "Login gagal", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            txtPassword.Clear();
            txtPassword.Focus();
        }
    }   
}
