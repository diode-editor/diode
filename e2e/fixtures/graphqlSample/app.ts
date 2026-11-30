const gql = (s: TemplateStringsArray) => s.join("");
export const q = gql`
    query Names {
        books {
            title
        }
    }
`;
