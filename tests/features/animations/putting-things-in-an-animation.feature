Feature: Putting names, effects, sounds and pictures into an animation

  Background:
    Given I have the animation "My text pop" open
    And I am typing just after its name in the HTML

  @screen @17/put-in-at-cursor
  Scenario Outline: Each button puts its piece where I am typing
    When I press "<button>"
    Then "<button>" goes in where I am typing
    When I press "Play"
    Then the preview shows "<what>"

    Examples:
      | button    | what                |
      | {amount}  | an amount           |
      | {message} | a message           |
      | Confetti  | falling confetti    |
      | Fireworks | fireworks going off |
      | Hearts    | floating hearts     |
      | Sparks    | flying sparks       |
      | Snow      | falling snow        |
      | Streamers | flying streamers    |

  @screen @17/picture-or-font
  Scenario: A sound, a picture and a font of mine
    Given I added these files:
      | name          | kind    |
      | Pink card.png | Picture |
      | Plumbo        | Font    |
    When I open "Picture or font…"
    And I choose "A picture…"
    And I press the key "Esc"
    Then the animation "My text pop" is as I left it
    When I press "Sound"
    And I choose the file "Whoosh"
    Then "Whoosh" goes in where I am typing
    When I open "Picture or font…"
    And I choose "A picture…"
    And I choose the file "Pink card.png"
    Then "Pink card.png" goes in where I am typing
    And the preview shows "Pink card.png"
    When I open "Picture or font…"
    And I choose "A font…"
    And I choose the file "Plumbo"
    Then "CSS" has the words "Plumbo"
