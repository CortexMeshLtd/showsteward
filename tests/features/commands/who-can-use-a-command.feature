Feature: Who can use a command, and how often

  @core @7/followers-only-command @commands/each-level-and-above
  Scenario Outline: Each choice lets in those above it too
    Given Kettle_Kat followed me
    And I have the command "!hello", with:
      | what           | is    |
      | Who can use it | <who> |
    When these people chat:
      | who       | says   |
      | <too low> | !hello |
      | <enough>  | !hello |
    Then ShowSteward answers only <enough>

    Examples:
      | who       | too low    | enough     |
      | Followers | NewHere    | Kettle_Kat |
      | Followers | NewHere    | SubSam     |
      | Subs      | Kettle_Kat | SubSam     |
      | Subs      | Kettle_Kat | VipVera    |
      | VIPs      | SubSam     | VipVera    |
      | Mods      | VipVera    | ModMina    |

  @core @commands/cannot-tell-who-follows
  Scenario: Twitch can't say whether a viewer follows me
    Given I have the command "!hello", with:
      | what           | is        |
      | Who can use it | Followers |
    And Twitch does as it is asked, but doesn't answer
    When these people chat:
      | who      | says   |
      | Rookwood | !hello |
      | SubSam   | !hello |
    Then ShowSteward answers SubSam
    When 16 seconds pass
    Then nothing is said in chat

  @core @commands/my-own-role-opens-it
  Scenario: A role of my own lets somebody in
    Given Kettle_Kat has the role "Friend"
    And I have the command "!hello", with:
      | what           | is     |
      | Who can use it | Mods   |
      | Or anyone with | Friend |
    When these people chat:
      | who        | says   |
      | Rookwood   | !hello |
      | Kettle_Kat | !hello |
    Then ShowSteward answers only Kettle_Kat

  @screen @commands/roles-add-nothing-to-everyone
  Scenario: A role adds nothing when everyone can use a command, or add a quote
    Given I have the role "Friend"
    And I have the command "!hello", with:
      | what           | is     |
      | Who can use it | Mods   |
      | Or anyone with | Friend |
    When I open the command "!hello"
    And I open "When it runs"
    And I choose "Everyone" for "Who can use it"
    Then the page says "Everyone can use it, so roles add nothing."
    When I open the Quotes page
    And I press "Role" on "Who can add quotes"
    And I choose "Friend"
    And I choose "Everyone" for "Who can add quotes"
    Then the page says "Everyone can add, so roles add nothing."
