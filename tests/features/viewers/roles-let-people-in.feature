Feature: A role lets people use a command

  Background:
    Given I am signed in to Twitch
    And I have the role "Friend"
    And I have the role "Artist"

  @screen @66/command-for-a-role
  Scenario: Let anyone with a role use my command
    Given I have the command "!hug", with:
      | what           | is   |
      | Who can use it | Subs |
    When I open the command "!hug"
    And I open "When it runs"
    And I press "Role"
    Then the menu has:
      | choice                 |
      | Friend                 |
      | Artist                 |
      | Make a role in Viewers |
    When I choose "Artist"
    Then "Or anyone with" says "Artist"
    And the page says "mossy_owl isn't a sub, but has the role Artist"
    And I can press "Make a role in Viewers"
    When I choose "Everyone"
    Then the page says "Everyone can use it, so roles add nothing."
    When I choose "Subs"
    Then "Or anyone with" says "Artist"
    When I open the Commands page
    Then "!hug" says "Subs, Artist"

  @screen @66/built-in-for-a-role @66/about-themselves-commands
  Scenario: The built-in commands about themselves, and one for a role
    When I open the Commands page
    Then my settings are:
      | setting    | is  |
      | !watchtime | off |
      | !firstseen | off |
      | !messages  | off |
    And "!watchtime" says "everyone"
    When I open the command "!watchtime"
    Then "Cooldown" has the words "2"
    And the page says:
      | words                                                                                 |
      | minutes, for each person                                                              |
      | When there's nothing yet                                                              |
      | Never said in chat                                                                    |
      | Your notes and your roles.                                                            |
      | Each choice includes the ones to its right. Roles can be added with any other choice. |
    When I choose "Mods"
    And I press "Role"
    And I choose "Artist"
    Then the page says "friendly_fern isn't a mod, but has the role Artist"
    When I open the Commands page
    Then "!watchtime" says "or anyone with Artist"

  @core @viewers/role-opens-a-command
  Scenario: A role adds people to a command and never keeps anyone out
    Given I have the command "!hug", with:
      | what           | is     |
      | Reply in chat  | Hugs!  |
      | Who can use it | Subs   |
      | Or anyone with | Friend |
      | Cooldown       | none   |
    When Kettle_Kat says "!hug" in chat
    Then nothing is said in chat
    When I give Kettle_Kat the role "Friend"
    And Kettle_Kat says "!hug" in chat
    Then ShowSteward says "Hugs!" in chat
    When SubSam says "!hug" in chat
    Then ShowSteward says "Hugs!" in chat
    When I take the role "Friend" off Kettle_Kat
    And Kettle_Kat says "!hug" in chat
    Then nothing is said in chat

  @screen @66/rule-check-role
  Scenario: A rule checks for a role
    Given I have the rule "Friends wave", with:
      | what  | is                              |
      | Check | The viewer is a sub, VIP or mod |
    When I open the rule "Friends wave"
    And I open "The viewer is a sub, a VIP or a mod"
    And I turn off "Subs"
    And I turn off "VIPs"
    And I turn off "Mods"
    And I press "Role"
    And I choose "Friend"
    Then the page says "The viewer has Friend"

  @core @viewers/rule-for-a-role
  Scenario: Who gets past a check for a role, and when the role is gone only I do
    Given I have the rule "Friends wave", with:
      | what        | is                                  |
      | Starts when | Someone types "!wave"               |
      | Check       | The viewer has Friend               |
      | Step 1      | Send a chat message: Hello, friend! |
    And Kettle_Kat has the role "Friend"
    When Kettle_Kat says "!wave" in chat
    Then ShowSteward says "Hello, friend!" in chat
    When ModMina says "!wave" in chat
    Then nothing is said in chat
    When I say "!wave" in chat
    Then ShowSteward says "Hello, friend!" in chat
    When I delete the role "Friend"
    And Kettle_Kat says "!wave" in chat
    Then nothing is said in chat
    When I say "!wave" in chat
    Then ShowSteward says "Hello, friend!" in chat
