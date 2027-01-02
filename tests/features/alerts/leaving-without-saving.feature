Feature: Nothing I typed is lost without asking

  @screen @8b/alert-editor @8b/command-editor @8b/built-in-command @8b/variations-page
  Scenario Outline: What saves as I go is saved, however quickly I leave
    Given the cheer alert has the sizes "1,000 or more"
    And I have the <thing> open
    When I type "<value>" in "<box>"
    And I press <way out>
    Then I am not asked anything
    When I open the <thing>
    Then "<box>" is set to "<value>"

    Examples:
      | thing                             | box                | value                    | way out                  |
      | cheer alert                       | Second line        | You are a legend         | "Commands" on "the menu" |
      | sizes of the cheer alert          | Line 1: amount     | 1,500                    | "Commands" on "the menu" |
      | command "!lurk"                   | Reply in chat      | Cosy lurk, {user}        | "Themes" on "the menu"   |
      | command "!lurk"                   | Reply in chat      | Cosy lurk, {user}        | "Commands" on "the path" |
      | command "!lurk"                   | Reply in chat      | Cosy lurk, {user}        | "Back" on "the page"     |
      | command "!title"                  | When it is changed | The title is now {title} | "Themes" on "the menu"   |
      | settings of the widget "Goal bar" | Name               | Nether fund              | "Themes" on "the menu"   |

  @screen @8b/command-me-step
  Scenario Outline: What can't be saved asks every way out, and says why
    Given the cheer alert has:
      | what              | is            |
      | How long it stays | 10 seconds    |
      | Sizes             | 1,000 or more |
    And I have the command "!teapot", with:
      | what                | is        |
      | Send a chat message | Kettle on |
    And I have the <thing> open
    When I set "<box>" to "<value>"
    Then the page says "<why>"
    When I press "Back"
    Then I am asked "Your changes to <name> aren't saved"
    And the question says "<why> If you leave now, they are lost."
    When I answer "Keep editing"
    And I press "<page>" on "the path"
    Then I am asked "Your changes to <name> aren't saved"
    When I press the key "Esc"
    Then "<box>" is set to "<value>"
    When I press "Home" on "the menu"
    And I answer "Leave anyway"
    Then the Home page opens
    And the <what is kept> is as I left it

    Examples:
      | thing                    | box                   | value                  | name            | page     | what is kept      | why                                                |
      | cheer alert              | Seconds it stays      | ages                   | the Cheer alert | Alerts   | cheer alert       | Enter a number of seconds using digits only.       |
      | sizes of the cheer alert | Line 1: amount        | lots                   | the Cheer sizes | Alerts   | cheer alert       | Line 1: enter the lowest amount using digits only. |
      | command "!lurk"          | s for everyone        | soon                   | !lurk           | Commands | command "!lurk"   | Enter a number of seconds using digits only.       |
      | command "!lurk"          | Reply in chat         | /me lurks              | !lurk           | Commands | command "!lurk"   | Twitch would treat it as a chat command.           |
      | command "!teapot"        | Send a chat message   | /me puts the kettle on | !teapot         | Commands | command "!teapot" | Twitch would treat it as a chat command.           |
      | command "!title"         | When it is changed    |                        | !title          | Commands | command "!title"  | The reply cannot be empty.                         |
      | command "!title"         | Cooldown              | a bit                  | !title          | Commands | command "!title"  | Type a whole number of seconds.                    |

  @screen @8b/widget-settings
  Scenario: A widget's number that can't be right, and then one that can
    Given I have the settings of the widget "Goal bar" open
    When I set "Target" to "lots"
    Then the page says "Type a number from 0.01 to 1,000,000,000."
    When I press "Themes" on "the menu"
    Then the question says "If you leave now, they are lost."
    When I answer "Keep editing"
    Then "Target" is set to "lots"
    When I set "Target" to "250"
    And I set "Name" to "Nether fund"
    And I press "Themes" on "the menu"
    Then I am not asked anything
    When I open the settings of the widget "Goal bar"
    Then "Target" is set to "250"
    And "Name" is set to "Nether fund"

  @screen @alerts/slider-just-moved-is-kept
  Scenario: A widget's slider I only just moved is kept when I leave
    Given I have the settings of the widget "Chat" open
    When I move "Text size" to "90 pixels" and go to "Themes" at once
    Then I am not asked anything
    When I open the settings of the widget "Chat"
    Then "Text size" is set to "90 pixels"

  @screen @8b/rule-editor
  Scenario: A changed rule waits for Save
    Given I have the rule "Tea time", with:
      | what                | is        |
      | Send a chat message | Kettle on |
    And I have the rule "Tea time" open
    When I set "Send a chat message" to "Tea, anyone?"
    Then the page says "Not saved: press Save to keep your changes"
    And the rule "Tea time" is as I left it
    When I press "Home" on "the menu"
    Then I am asked "Save your changes to Tea time?"
    When I answer "Save"
    Then the Home page opens
    And the rule "Tea time" has:
      | what                | is           |
      | Send a chat message | Tea, anyone? |

  @screen @8b/rule-with-empty-name
  Scenario Outline: A changed rule asks every way out, and Save says when it isn't finished
    Given I have the rule "Tea time", with:
      | what | is        |
      | Wait | 5 seconds |
    And I have the rule "Tea time" open
    When I set "<box>" to "<value>"
    And I press "Back"
    Then I am asked "Save your changes to <name>?"
    When I answer "Save"
    Then I am asked "Your changes to <name> aren't saved"
    And the question says "<why>"
    When I answer "Keep editing"
    And I press "Automation" on "the path"
    Then I am asked "Save your changes to <name>?"
    When I press the key "Esc"
    Then "<box>" is set to "<value>"
    When I press "Home" on "the menu"
    And I answer "Don't save"
    Then the Home page opens
    And the rule "Tea time" is as I left it

    Examples:
      | box              | value | name      | why                                                      |
      | Rule name        |       | this rule | Your changes aren't finished, so they haven't been saved |
      | Wait, in seconds | ages  | Tea time  | Type a number from 0                                     |

  @journey @8b/rule-saved-every-way-out
  Scenario Outline: Leaving from the main window, or closing the Studio, asks too
    Given I have the <thing>, with:
      | what                | is        |
      | Send a chat message | Kettle on |
    And I have the <thing> open
    When I set "<box>" to "<value>"
    And I open the dashboard
    And I press "Add music" on "Music"
    Then I am asked "<question>"
    When I answer "Keep editing"
    And I close the Studio
    Then I am asked "<question>"
    And the Studio is open
    When I answer "<answer>"
    Then the Studio isn't open
    And the <thing> has:
      | what  | is     |
      | <box> | <kept> |

    Examples:
      | thing             | box                 | value                  | question                             | answer       | kept         |
      | rule "Tea time"   | Send a chat message | Tea, anyone?           | Save your changes to Tea time?       | Save         | Tea, anyone? |
      | rule "Tea time"   | Rule name           |                        | Save your changes to this rule?      | Don't save   | Tea time     |
      | command "!teapot" | Send a chat message | /me puts the kettle on | Your changes to !teapot aren't saved | Leave anyway | Kettle on    |

  @journey @8b/command-saved-every-way-out
  Scenario: A command is saved from the main window, and as the Studio closes
    Given I have the command "!teapot", with:
      | what                | is        |
      | Send a chat message | Kettle on |
    And I have the command "!teapot" open
    When I set "Send a chat message" to "Kettle on!"
    And I open the dashboard
    And I press "Add music" on "Music"
    Then I am not asked anything
    And the command "!teapot" has:
      | what                | is         |
      | Send a chat message | Kettle on! |
    When I open the command "!teapot"
    And I set "Send a chat message" to "Tea, anyone?", and close the Studio at once
    Then the Studio isn't open
    And the command "!teapot" has:
      | what                | is           |
      | Send a chat message | Tea, anyone? |

  @screen @8b/raid-alert-rule
  Scenario: Leaving an alert's rule asks every way back, and Don't save leaves the alert alone
    Given I am on the Alerts page
    And I have the rule of the raid alert open
    When I add the check "The time of day"
    And I press "Back"
    Then I am asked "Save your changes to Raid alert?"
    And the question says "If the alert editor can't show it, Raid alert is changed here from now on, and the alert editor only shows it."
    When I answer "Keep editing"
    And I press "Alerts" on "the path"
    Then I am asked "Save your changes to Raid alert?"
    When I answer "Keep editing"
    And I press "Back" on "my mouse"
    Then I am asked "Save your changes to Raid alert?"
    When I answer "Don't save"
    Then "Raid alert" opens
    And I am told "Changes thrown away"
    And I am not asked anything
    And its own page can change the raid alert

  @screen @8b/alerts-own-rule
  Scenario: Saving a change to an alert's rule as I leave
    Given I have the rule of the follow alert open
    When I add the check "The time of day"
    And I press "Themes" on "the menu"
    And I answer "Keep editing"
    Then the page says "The time of day"
    And the follow alert is as I left it
    When I press "Themes" on "the menu"
    And I answer "Save"
    Then the Themes page opens
    When I open the follow alert
    Then the page says "Changed in the rule editor"
    And its own page can't change the follow alert

  @screen @8b/priced-command-rule
  Scenario: The rule of a command that costs Coins
    Given I have the command "!brew", with:
      | what          | is        |
      | Price         | 250 Coins |
      | Reply in chat | Brewing   |
    And I have the command "!brew" open
    When I press "Open in the rule editor"
    Then the page says "Costs 250 Coins (taken once the checks pass)"
    And I can press "Change it in the command editor"
    And the page has no "Price"
    And "Checks" doesn't say "Coins"
    And the page doesn't say "These, in order"
    When I add the step "Wait"
    And I press "Save"
    Then I am not asked anything
    When I set "Reply in chat" to "Brewed"
    And I press "Home" on "the menu"
    And I answer "Save"
    Then the command "!brew" has:
      | what          | is        |
      | Price         | 250 Coins |
      | Reply in chat | Brewed    |
      | Wait          | 5 seconds |
    When I open the command "!brew"
    Then "Reply in chat" is set to "Brewed"

  @journey @8b/update-with-unsaved-change @alerts/tray-quit-by-hand
  Scenario Outline: Quitting asks about unsaved work first
    Given I have the rule of the follow alert open
    When I add the check "The time of day"
    And I press "Quit ShowSteward" on "the tray icon"
    Then I am asked "Save your changes to Follow alert?"
    When I answer "Keep editing"
    Then the Studio is open
    And the page says "The time of day"
    When I press "Quit ShowSteward" on "the tray icon"
    And I answer "<answer>"
    Then ShowSteward is closed
    When I start ShowSteward
    Then its own page <can or can't> change the follow alert

    Examples:
      | answer     | can or can't |
      | Save       | can't        |
      | Don't save | can          |
