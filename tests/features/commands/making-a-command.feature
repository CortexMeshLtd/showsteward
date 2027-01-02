Feature: Making and changing a command

  @screen @commands/new-command-starts-simple
  Scenario: A new command starts simple, and is only made when I press Save
    Given I am on the Commands page
    When I press "New command"
    Then the keyboard is on "Viewers type"
    And "Reply in chat" is open
    And "When it runs" says "Everyone · 10 s cooldown · free"
    When I fill in:
      | box           | words  |
      | Viewers type  | !hello |
      | Reply in chat | Hi     |
    Then the page says "Not saved: press Save to keep it"
    And ShowSteward isn't asked to do anything
    When I go to another page
    Then I am asked "Save your changes to this command?"

  @screen @7/when-it-runs-line
  Scenario: When it runs says each thing I set, and opens itself when something in it is wrong
    Given I am on the Commands page
    And I pressed "New command"
    When I fill in:
      | box           | words  |
      | Viewers type  | !hello |
      | Reply in chat | Hi     |
    And I open "When it runs"
    And I choose "Mods" for "Who can use it"
    And I set "min each" to "5"
    And I turn on "Only while I'm live"
    And I turn off "Mods skip the cooldown"
    Then "When it runs" says "Mods · 10 s cooldown, 5 min each · free · mods wait too · only while you're live"
    When I set "s for everyone" to "soon"
    And I press "When it runs"
    Then "When it runs" closes
    When I press "Save"
    Then "When it runs" opens
    And I am told "Enter a number of seconds using digits only."

  @screen @7/second-message-step
  Scenario: I add a second message to a command
    Given I have the command "!kettle", with:
      | what          | is          |
      | Reply in chat | Kettle's on |
    When I open the command "!kettle"
    And I add the step "Send a chat message"
    And I type "Milk?" in "Chat message"
    And I press the key "Tab"
    Then the command "!kettle" has:
      | what | is                           |
      | Step | Reply in chat: "Kettle's on" |
      | Step | Send a chat message: "Milk?" |
    And "What it does" says "2 steps"
    And the preview shows "Kettle's on"
    And the preview shows "Milk?"

  @screen @7/field-names
  Scenario: Everything about a command is on its own page
    Given I have the command "!kettle", with:
      | what          | is                           |
      | Reply in chat | Kettle's on                  |
      | Step          | Wait 2 seconds               |
      | Step          | Send a chat message: "Milk?" |
      | Step          | Read aloud: "{input}"        |
      | Costs points  | 50                           |
    When I open the command "!kettle"
    And I open "Step 3"
    Then I can change:
      | what                 |
      | Reply in chat        |
      | Wait                 |
      | Send a chat message  |
      | Read "{input}" aloud |
      | Costs points         |
    And the page has no "Advanced"
    And a screen reader reads out:
      | name         |
      | Viewers type |
      | Speed        |
      | Volume       |

  @core @7/rule-editor-changes-kept
  Scenario: What I added in the rule editor stays when I change the reply
    Given I have the command "!hug", with:
      | what          | is                         |
      | Reply in chat | A hug                      |
      | Costs points  | 50                         |
      | Trigger       | You play it by hand        |
      | Check         | First time in your chat    |
      | Step          | Wait 2 seconds             |
      | Step          | Send a chat message: "Aww" |
    When I change the command "!hug" to have:
      | what          | is        |
      | Reply in chat | A big hug |
    Then the command "!hug" has:
      | what          | is                         |
      | Reply in chat | A big hug                  |
      | Costs points  | 50                         |
      | Trigger       | You play it by hand        |
      | Check         | First time in your chat    |
      | Step          | Wait 2 seconds             |
      | Step          | Send a chat message: "Aww" |

  @screen @commands/shows-what-the-rule-editor-added
  Scenario: A command shows what I added in the rule editor
    Given my viewer points are called "Coins"
    And I have the command "!hug", with:
      | what         | is                      |
      | Costs points | 50                      |
      | Trigger      | You play it by hand     |
      | Check        | First time in your chat |
    When I open the command "!hug"
    Then these say:
      | what         | says                                        |
      | When it runs | 50 Coins                                    |
      | When it runs | also by hand                                |
      | When it runs | only if it is their first time in your chat |
    When I open "When it runs"
    Then these say:
      | what             | says                                |
      | Also starts when | You play it by hand                 |
      | Only if          | It is their first time in your chat |
    And "Costs points" is on
    And "Price" is set to "50"

  @core @7/slash-reply-refused
  Scenario Outline: A command that can't work is refused
    When I make the command "<name>", with:
      | what   | is   |
      | <what> | <is> |
    Then I am told "<why>"
    And there is no command "<name>"

    Examples:
      | name      | what          | is             | why                                                                                             |
      | !oops     | Reply in chat | /ban everyone  | Step 1, Reply in chat cannot start with / or . because Twitch would treat it as a chat command. |
      | !oops     | Reply in chat | .ban everyone  | Step 1, Reply in chat cannot start with / or . because Twitch would treat it as a chat command. |
      | !oops     | Reply in chat | 501 characters | Step 1, Reply in chat must be at most 500 characters.                                           |
      | !oops     | Steps         | none           | A command needs at least one step: add what it should do.                                       |
      | !oops     | Also works as | 11 names       | A command can have at most 10 other names.                                                      |
      | two words | Reply in chat | Hi             | The command name must be 1 to 50 letters, digits or _ with no spaces, such as discord.          |

  @core @commands/what-a-command-can-be
  Scenario Outline: I already have as many as ShowSteward keeps
    Given I have <most> <things>
    When I make the <thing> "<name>"
    Then I am told "ShowSteward keeps at most <most> <why>."
    And there is no <thing> "<name>"

    Examples:
      | thing         | things         | name     | most | why      |
      | command       | commands       | !onemore | 200  | commands |
      | command group | command groups | One more | 20   | groups   |

  @screen @commands/refused-reply-says-so-there
  Scenario: A refused reply says why where I typed it
    Given I am on the Commands page
    And I pressed "New command"
    When I fill in:
      | box           | words         |
      | Viewers type  | !oops         |
      | Reply in chat | /ban everyone |
    And I press "Save"
    Then "Reply in chat" says "Step 1, Reply in chat cannot start with / or . because Twitch would treat it as a chat command."
    And my changes are still on the page

  @screen @commands/new-command-with-a-full-disk
  Scenario: A new command my disk had no room for can be saved again
    Given I have no commands
    And I am on the Commands page
    When I press "New command" on "No commands yet"
    And I fill in:
      | box           | words       |
      | Viewers type  | !water      |
      | Reply in chat | Drink some! |
    And my disk is full
    And I press "Save"
    Then the page says "Not saved: your disk is full"
    When my disk has room again
    And I type "Drink more!" in "Reply in chat"
    And I press "Save"
    Then the page says "Saved a moment ago"
    And I have only the command "!water"
    And the command "!water" has:
      | what          | is          |
      | Reply in chat | Drink more! |

  @core @commands/word-already-taken
  Scenario Outline: Two things can't answer to the same word
    Given I have the command "!discord", with:
      | what          | is  |
      | Also works as | !dc |
    And I have the counter "Deaths", with:
      | what    | is      |
      | Command | !deaths |
    And I have the wheel "Forfeits", with:
      | what    | is    |
      | Command | !spin |
    And I have the giveaway "Game key", with:
      | what    | is   |
      | Command | !key |
    When I make the command "!<word>"
    Then I am told '!<word> is already used by <what has it>.'
    And there is no command "!<word>"

    Examples:
      | word   | what has it                    |
      | dc     | the command !discord           |
      | deaths | the counter "Deaths"           |
      | spin   | the wheel "Forfeits"           |
      | key    | the giveaway "Game key"        |
      | join   | giveaways and the Coins raffle |

  @core @commands/switch-on-a-taken-word
  Scenario: I switch on a command whose word is in use by now
    Given I have the command "!hello"
    And the command "!hello" is off
    And I have the command "!welcome", with:
      | what          | is     |
      | Also works as | !hello |
    When I turn on the command "!hello"
    Then I am told "!hello is already used by the command !welcome."
    And the command "!hello" is off

  @core @commands/changed-in-two-places
  Scenario: A command or rule was changed somewhere else while I had it open
    Given I have the command "!hello"
    And I have the rule "Water"
    When the command "!hello" is changed in another window
    And I save my older copy of the command "!hello"
    Then I am told "This was changed somewhere else after you opened it, so nothing was saved."
    And the command "!hello" is as the other window left it
    When the rule "Water" is changed in another window
    And I save my older copy of the rule "Water"
    Then I am told "This was changed somewhere else after you opened it, so nothing was saved."
    And the rule "Water" is as the other window left it

  @core @commands/copy-a-command
  Scenario: I copy a command, and one I delete stays gone
    Given I have the command "!hug", with:
      | what          | is      |
      | Reply in chat | A hug   |
      | Also works as | !cuddle |
    And I have the command "!hug2"
    When I duplicate the command "!hug"
    Then the command "!hug3" has:
      | what          | is    |
      | Reply in chat | A hug |
      | Also works as |       |
    When I delete the command "!hug"
    And ShowSteward restarts
    Then there is no command "!hug"

  @screen @commands/delete-asks-first
  Scenario Outline: Deleting something asks first, and I can keep it
    Given I have the <thing> "<name>" open
    When I press "Delete"
    Then I am asked "Delete <name>?"
    When I answer "Keep it"
    Then ShowSteward isn't asked to do anything
    When I press "Delete"
    And I answer "Delete"
    Then I am told "Deleted <name>"
    And "<name>" isn't in the list

    Examples:
      | thing   | name   |
      | command | !hello |
      | counter | Deaths |
      | rule    | Water  |
