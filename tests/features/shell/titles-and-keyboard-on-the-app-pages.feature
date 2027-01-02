Feature: The pages under App by their title and by keyboard

  @screen @32b/window-titles @32b/app-pages-by-keyboard
  Scenario Outline: The window is named after the page, and the keyboard is enough to use it
    When I open the <page> page
    Then the Studio says "Studio · <title>"
    And the keyboard reaches everything on the page
    And a screen reader can name everything on the page

    Examples:
      | page                  | title                                      |
      | General               | General                                    |
      | Appearance            | Appearance                                 |
      | Backups and moving    | Backups and moving                         |
      | Restore from a backup | Backups and moving · Restore from a backup |
      | Diagnostics           | Diagnostics                                |
      | Warnings              | Warnings                                   |
      | About and support     | About and support                          |
      | Licences and notices  | About and support · Licences and notices   |
      | AI assistants         | AI assistants                              |

  @by-hand @to-build @shell/one-page-with-narrator
  Scenario: A page read aloud by Narrator
    Given Narrator is on
    When I go through the General page with the keyboard
    Then Narrator says what each switch and button is, and whether it is on
